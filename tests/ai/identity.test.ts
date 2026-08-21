import { describe, expect, it } from "vitest";
import { extractAppointmentIdentity } from "@/lib/appointments/ai-conversation/identity";

describe("extractAppointmentIdentity", () => {
  const appointmentId = "6b1f6b2e-6c2b-4c9a-9f5e-3a2b1c0d9e8f";
  const token = "abc123XYZ_-token";

  it("extracts appointmentId and accessToken from a real manage-link URL", () => {
    const text = `Here it is: https://clinic.example.test/book/my-clinic/manage/${appointmentId}?token=${token}`;
    expect(extractAppointmentIdentity(text)).toEqual({ appointmentId, accessToken: token });
  });

  it("extracts from a link embedded in a longer sentence", () => {
    const text = `I want to cancel it, here's my link https://clinic.example.test/book/my-clinic/manage/${appointmentId}?token=${token} thanks`;
    expect(extractAppointmentIdentity(text)).toEqual({ appointmentId, accessToken: token });
  });

  it("returns null for a message with no link -- a name or claim alone is never sufficient", () => {
    expect(extractAppointmentIdentity("My name is John Smith and I'd like to cancel my appointment")).toBeNull();
    expect(extractAppointmentIdentity("It's the one for tomorrow at 2pm")).toBeNull();
  });

  it("returns null for an unrelated URL", () => {
    expect(extractAppointmentIdentity("https://example.com/some/other/path")).toBeNull();
  });

  it("decodes a URL-encoded token", () => {
    const encoded = encodeURIComponent("token+with/special=chars");
    const text = `https://clinic.example.test/book/my-clinic/manage/${appointmentId}?token=${encoded}`;
    expect(extractAppointmentIdentity(text)?.accessToken).toBe("token+with/special=chars");
  });
});
