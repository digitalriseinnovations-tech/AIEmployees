import { describe, expect, it, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { publicHoldAppointmentSlot, publicConfirmAppointmentHold } from "@/lib/appointments/public-booking";
import { dispatchNotification } from "@/lib/notifications/dispatch";
import * as emailModule from "@/lib/notifications/email";
import { createTestBusiness, createBookableAppointmentDomainSetup, cleanupTestBusiness, type TestBusiness } from "../setup/fixtures";

describe("dispatchNotification", () => {
  const admin = createAdminClient();
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;

  beforeAll(async () => {
    business = await createTestBusiness("Dispatch Notifications Clinic");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function createPendingConfirmationJob(email: string) {
    const holdResult = await publicHoldAppointmentSlot(admin, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: `2026-11-0${Math.ceil(Math.random() * 9)}T09:00:00Z`,
    });
    if (!holdResult.ok) throw new Error(`setup failed: ${holdResult.reason}`);
    const confirmResult = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      contactName: "Notify Patient",
      contactEmail: email,
    });
    if (!confirmResult.ok) throw new Error(`setup failed: ${confirmResult.reason}`);

    const { data: job } = await admin
      .from("notification_jobs")
      .select("id")
      .eq("correlation_id", confirmResult.correlationId)
      .single();
    return job!.id as string;
  }

  it("sends the real email content and marks the job 'sent' on success", async () => {
    const sendEmailSpy = vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: true, providerMessageId: "msg_1" });
    const jobId = await createPendingConfirmationJob(`dispatch-success-${crypto.randomUUID()}@example.test`);

    await dispatchNotification(admin, jobId, { origin: "https://clinic.example.test" });

    expect(sendEmailSpy).toHaveBeenCalledTimes(1);
    const callArgs = sendEmailSpy.mock.calls[0][0];
    expect(callArgs.subject).toContain("Confirmed");
    expect(callArgs.html).toContain("clinic.example.test/book/");
    expect(callArgs.html).toContain("/manage/");

    const { data: job } = await admin.from("notification_jobs").select("status, sent_at").eq("id", jobId).single();
    expect(job?.status).toBe("sent");
    expect(job?.sent_at).not.toBeNull();
  });

  it("marks the job 'failed' (never 'sent') when the email provider call fails", async () => {
    vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: false, reason: "resend_http_500: boom" });
    const jobId = await createPendingConfirmationJob(`dispatch-failure-${crypto.randomUUID()}@example.test`);

    await dispatchNotification(admin, jobId, { origin: "https://clinic.example.test" });

    const { data: job } = await admin.from("notification_jobs").select("status, sent_at").eq("id", jobId).single();
    expect(job?.status).toBe("failed");
    expect(job?.sent_at).toBeNull();
  });

  it("is a no-op for a job that is not pending (never re-sends an already-dispatched job)", async () => {
    const sendEmailSpy = vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: true, providerMessageId: "msg_2" });
    const jobId = await createPendingConfirmationJob(`dispatch-idempotent-${crypto.randomUUID()}@example.test`);

    await dispatchNotification(admin, jobId, { origin: "https://clinic.example.test" });
    expect(sendEmailSpy).toHaveBeenCalledTimes(1);

    await dispatchNotification(admin, jobId, { origin: "https://clinic.example.test" });
    expect(sendEmailSpy).toHaveBeenCalledTimes(1); // still 1 -- the second call saw status='sent', not 'pending'
  });

  it("is a no-op for an unknown job id", async () => {
    const sendEmailSpy = vi.spyOn(emailModule, "sendEmail");
    await dispatchNotification(admin, crypto.randomUUID(), { origin: "https://clinic.example.test" });
    expect(sendEmailSpy).not.toHaveBeenCalled();
  });
});
