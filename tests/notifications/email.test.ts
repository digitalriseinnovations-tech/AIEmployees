import { describe, expect, it, afterEach, vi } from "vitest";
import { sendEmail } from "@/lib/notifications/email";

const ORIGINAL_KEY = process.env.RESEND_API_KEY;
const ORIGINAL_FROM = process.env.RESEND_FROM_EMAIL;
const ORIGINAL_EMAIL_FROM = process.env.EMAIL_FROM;

afterEach(() => {
  vi.unstubAllGlobals();
  if (ORIGINAL_KEY === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = ORIGINAL_KEY;
  if (ORIGINAL_FROM === undefined) delete process.env.RESEND_FROM_EMAIL;
  else process.env.RESEND_FROM_EMAIL = ORIGINAL_FROM;
  if (ORIGINAL_EMAIL_FROM === undefined) delete process.env.EMAIL_FROM;
  else process.env.EMAIL_FROM = ORIGINAL_EMAIL_FROM;
});

describe("sendEmail", () => {
  it("sends via the real Resend HTTP API shape and resolves ok on a 2xx response with a message id", async () => {
    process.env.RESEND_API_KEY = "test-key";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "msg_123" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendEmail({ to: "patient@example.test", subject: "Confirmed", html: "<p>hi</p>", text: "hi" });

    expect(result).toEqual({ ok: true, providerMessageId: "msg_123" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer test-key", "Content-Type": "application/json" }),
      }),
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ to: ["patient@example.test"], subject: "Confirmed", html: "<p>hi</p>", text: "hi" });
  });

  it("returns email_not_configured (never throws, never claims success) when RESEND_API_KEY is unset", async () => {
    delete process.env.RESEND_API_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendEmail({ to: "patient@example.test", subject: "x", html: "x", text: "x" });

    expect(result).toEqual({ ok: false, reason: "email_not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a resend_http_* failure reason (never 'sent') on a non-2xx response", async () => {
    process.env.RESEND_API_KEY = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 422, text: async () => "Invalid `to` field" }),
    );

    const result = await sendEmail({ to: "not-an-email", subject: "x", html: "x", text: "x" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("resend_http_422");
  });

  it("returns network_error (never throws) when fetch itself rejects", async () => {
    process.env.RESEND_API_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("DNS lookup failed")));

    const result = await sendEmail({ to: "patient@example.test", subject: "x", html: "x", text: "x" });

    expect(result).toEqual({ ok: false, reason: "network_error" });
  });

  it("uses EMAIL_FROM or RESEND_FROM_EMAIL when set, falling back to the Resend onboarding sender otherwise", async () => {
    process.env.RESEND_API_KEY = "test-key";
    delete process.env.RESEND_FROM_EMAIL;
    delete process.env.EMAIL_FROM;
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "msg_1" }) });
    vi.stubGlobal("fetch", fetchMock);

    await sendEmail({ to: "patient@example.test", subject: "x", html: "x", text: "x" });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).from).toBe("onboarding@resend.dev");

    process.env.RESEND_FROM_EMAIL = "clinic@example.test";
    await sendEmail({ to: "patient@example.test", subject: "x", html: "x", text: "x" });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).from).toBe("clinic@example.test");

    // EMAIL_FROM (this project's actual configured variable name) takes
    // priority over RESEND_FROM_EMAIL when both are set.
    process.env.EMAIL_FROM = "Clinic <clinic2@example.test>";
    await sendEmail({ to: "patient@example.test", subject: "x", html: "x", text: "x" });
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).from).toBe("Clinic <clinic2@example.test>");
  });
});
