import { describe, expect, it, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { publicHoldAppointmentSlot, publicConfirmAppointmentHold } from "@/lib/appointments/public-booking";
import { dispatchNotification, retryPendingNotifications } from "@/lib/notifications/dispatch";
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

  // A relative, unique-per-call offset -- see the identical comment in
  // tests/appointments/public-booking-rpcs.test.ts for why a hardcoded
  // future date eventually drifts past the 60-day booking horizon that
  // publicHoldAppointmentSlot now enforces (T-009.1/T-010).
  function daysFromNow(days: number): string {
    const d = new Date(Date.now() + days * 86_400_000);
    d.setUTCHours(9, 0, 0, 0);
    return d.toISOString();
  }

  async function createPendingConfirmationJob(email: string, dayOffset: number) {
    const holdResult = await publicHoldAppointmentSlot(admin, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: daysFromNow(dayOffset),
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
    const jobId = await createPendingConfirmationJob(`dispatch-success-${crypto.randomUUID()}@example.test`, 10);

    await dispatchNotification(admin, jobId, { origin: "https://clinic.example.test" });

    expect(sendEmailSpy).toHaveBeenCalledTimes(1);
    const callArgs = sendEmailSpy.mock.calls[0][0];
    expect(callArgs.subject).toContain("Confirmed");
    expect(callArgs.html).toContain("clinic.example.test/book/");
    expect(callArgs.html).toContain("/manage/");

    const { data: job } = await admin.from("notification_jobs").select("status, sent_at, provider_message_id").eq("id", jobId).single();
    expect(job?.status).toBe("sent");
    expect(job?.sent_at).not.toBeNull();
    expect(job?.provider_message_id).toBe("msg_1");
  });

  it("a single failed attempt stays 'pending' (retryable), never 'sent', and increments attempt_count (T-010 retry semantics)", async () => {
    vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: false, reason: "resend_http_500: boom" });
    const jobId = await createPendingConfirmationJob(`dispatch-failure-${crypto.randomUUID()}@example.test`, 11);

    await dispatchNotification(admin, jobId, { origin: "https://clinic.example.test" });

    const { data: job } = await admin.from("notification_jobs").select("status, sent_at, attempt_count").eq("id", jobId).single();
    expect(job?.status).toBe("pending");
    expect(job?.sent_at).toBeNull();
    expect(job?.attempt_count).toBe(1);
  });

  it("gives up permanently (status='failed') only once MAX_ATTEMPTS is reached, never retrying forever", async () => {
    vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: false, reason: "resend_http_500: still broken" });
    const jobId = await createPendingConfirmationJob(`dispatch-permanent-failure-${crypto.randomUUID()}@example.test`, 13);

    // MAX_ATTEMPTS is 5 (lib/notifications/dispatch.ts) -- attempts 1-4
    // should each leave the job 'pending' (retryable); the 5th is where it
    // permanently gives up.
    for (let attempt = 1; attempt <= 4; attempt++) {
      await dispatchNotification(admin, jobId, { origin: "https://clinic.example.test" });
      const { data: job } = await admin.from("notification_jobs").select("status, attempt_count").eq("id", jobId).single();
      expect(job?.status).toBe("pending");
      expect(job?.attempt_count).toBe(attempt);
    }

    await dispatchNotification(admin, jobId, { origin: "https://clinic.example.test" });
    const { data: finalJob } = await admin.from("notification_jobs").select("status, attempt_count, sent_at").eq("id", jobId).single();
    expect(finalJob?.status).toBe("failed");
    expect(finalJob?.attempt_count).toBe(5);
    expect(finalJob?.sent_at).toBeNull();
  });

  it("retryPendingNotifications only retries jobs that already had at least one attempt, and can succeed on a later retry", async () => {
    // A job with attempt_count = 0 (a brand-new job, not yet ever
    // dispatched) is left alone by the retry sweep -- see
    // retryPendingNotifications' own doc comment for why. Assertions below
    // check THIS job's own row state directly, not sendEmail call counts --
    // an earlier test in this same file/business deliberately leaves its
    // own job 'pending' with attempt_count > 0 (see the previous test), so
    // the business-wide retry sweep legitimately touches more than just
    // this one job when it runs.
    const sendEmailSpy = vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: false, reason: "transient" });
    const jobId = await createPendingConfirmationJob(`dispatch-retry-sweep-${crypto.randomUUID()}@example.test`, 14);

    await retryPendingNotifications(admin, { origin: "https://clinic.example.test" });
    // The freshly-created job (attempt_count still 0) is not picked up.
    const { data: beforeAnyAttempt } = await admin.from("notification_jobs").select("attempt_count").eq("id", jobId).single();
    expect(beforeAnyAttempt?.attempt_count).toBe(0);

    // One real (failed) attempt puts it at attempt_count = 1, pending --
    // now the sweep will pick it up.
    await dispatchNotification(admin, jobId, { origin: "https://clinic.example.test" });
    const { data: afterFirstAttempt } = await admin.from("notification_jobs").select("status, attempt_count").eq("id", jobId).single();
    expect(afterFirstAttempt).toMatchObject({ status: "pending", attempt_count: 1 });

    sendEmailSpy.mockResolvedValue({ ok: true, providerMessageId: "msg_retry_success" });
    const retriedCount = await retryPendingNotifications(admin, { origin: "https://clinic.example.test" });
    expect(retriedCount).toBeGreaterThanOrEqual(1);

    const { data: finalJob } = await admin.from("notification_jobs").select("status, sent_at").eq("id", jobId).single();
    expect(finalJob?.status).toBe("sent");
    expect(finalJob?.sent_at).not.toBeNull();
  });

  it("is a no-op for a job that is not pending (never re-sends an already-dispatched job)", async () => {
    const sendEmailSpy = vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: true, providerMessageId: "msg_2" });
    const jobId = await createPendingConfirmationJob(`dispatch-idempotent-${crypto.randomUUID()}@example.test`, 12);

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
