import { describe, expect, it, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  holdAppointmentSlot,
  confirmAppointmentHold,
  requestAppointmentReschedule,
  cancelAppointment,
} from "@/lib/appointments/booking";
import { computeDueReminders, runReminderWorker } from "@/lib/appointments/reminders";
import * as emailModule from "@/lib/notifications/email";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createBookableAppointmentDomainSetup,
  createTestContact,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

// Staff-side hold_appointment_slot (lib/appointments/booking.ts) enforces no
// minimum-notice/booking-horizon window at all -- those checks live only in
// the public/AI-facing layer (T-009.1) -- so it's the right fixture path for
// creating confirmed appointments at arbitrary near-future offsets (e.g.
// 1 hour from now) that the public flow's 2-hour minimum notice would reject.
async function bookConfirmed(
  client: TestUser["client"],
  businessId: string,
  serviceId: string,
  resourceId: string,
  contactId: string,
  startsAt: string,
) {
  const holdResult = await holdAppointmentSlot(client, { businessId, serviceId, resourceId, startsAt });
  if (!holdResult.ok) throw new Error(`Setup hold failed: ${holdResult.reason}`);
  const confirmResult = await confirmAppointmentHold(client, { appointmentId: holdResult.value.appointmentId, contactId });
  if (!confirmResult.ok) throw new Error(`Setup confirm failed: ${confirmResult.reason}`);
  return holdResult.value.appointmentId;
}

function hoursFromNow(now: Date, hours: number): string {
  return new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();
}

describe("computeDueReminders / runReminderWorker", () => {
  // notification_jobs has no INSERT/UPDATE grant for authenticated users
  // (notification_jobs_select_active_member is read-only by design, T-005)
  // -- runReminderWorker/dispatchNotification are service-role-only
  // operations in production (app/api/cron/reminders/route.ts uses
  // createAdminClient()), so tests must too. Booking the appointments
  // themselves still goes through owner.client, since that's a real
  // authenticated staff action.
  const admin = createAdminClient();
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let contactId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-reminders");
    business = await createTestBusiness("Reminders Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
    const contact = await createTestContact(business.id);
    contactId = contact.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("selects reminder_2h for an appointment inside (0h, 2h], reminder_24h for one inside (2h, 24h], and neither outside that range", async () => {
    const now = new Date();
    const dueSoonId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 1));
    const dueLaterId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 10));
    const notYetDueId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 30));

    const due = await computeDueReminders(admin, now);

    expect(due.find((d) => d.appointmentId === dueSoonId)?.notificationType).toBe("reminder_2h");
    expect(due.find((d) => d.appointmentId === dueLaterId)?.notificationType).toBe("reminder_24h");
    expect(due.some((d) => d.appointmentId === notYetDueId)).toBe(false);
  });

  it("is idempotent: running the worker twice back-to-back never creates a duplicate reminder for the same still-current appointment time", async () => {
    vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: true, providerMessageId: "msg_idempotent" });
    const now = new Date();
    const appointmentId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 2));

    const first = await runReminderWorker(admin, { now, origin: "https://clinic.example.test" });
    expect(first.created).toBeGreaterThanOrEqual(1);

    const second = await runReminderWorker(admin, { now, origin: "https://clinic.example.test" });

    const { data: jobs } = await owner.client
      .from("notification_jobs")
      .select("id")
      .eq("appointment_id", appointmentId)
      .eq("notification_type", "reminder_2h");
    expect(jobs).toHaveLength(1);
    expect(second.created).toBe(0);
  });

  it("reschedule automatically updates reminder timing: a reminder already sent for the old time no longer blocks a fresh reminder for the new time", async () => {
    vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: true, providerMessageId: "msg_reschedule" });
    const now = new Date();
    const appointmentId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 3));

    const firstRun = await runReminderWorker(admin, { now, origin: "https://clinic.example.test" });
    expect(firstRun.created).toBe(1);

    const rescheduleResult = await requestAppointmentReschedule(owner.client, {
      appointmentId,
      newStartsAt: hoursFromNow(now, 15),
    });
    expect(rescheduleResult.ok).toBe(true);

    // The old reminder_2h job still exists (sent, for the old time) but the
    // appointment's updated_at has moved past it, so it no longer counts as
    // "still relevant" -- a fresh reminder_24h (15h out) becomes due.
    const due = await computeDueReminders(admin, now);
    const dueForAppointment = due.find((d) => d.appointmentId === appointmentId);
    expect(dueForAppointment?.notificationType).toBe("reminder_24h");
  });

  it("cancellation automatically cancels future reminders: a cancelled appointment is never returned as due again", async () => {
    const now = new Date();
    const appointmentId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 4));

    const before = await computeDueReminders(admin, now);
    expect(before.some((d) => d.appointmentId === appointmentId)).toBe(true);

    const cancelResult = await cancelAppointment(owner.client, { appointmentId });
    expect(cancelResult.ok).toBe(true);

    const after = await computeDueReminders(admin, now);
    expect(after.some((d) => d.appointmentId === appointmentId)).toBe(false);
  });

  it("retries previously-failed jobs as part of the same worker run (retried count reflects the retry sweep)", async () => {
    // Assertions below check THIS appointment's own job row state directly,
    // not the run's total created/retried counts -- an earlier test in this
    // same describe block/business (the reschedule test) leaves behind an
    // appointment that is legitimately still "due" for a reminder it never
    // actually got dispatched for, so a business-wide worker run here can
    // reasonably pick that up too (same lesson as dispatch.test.ts's own
    // retry-sweep test).
    const now = new Date();
    const failingId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 5));

    vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: false, reason: "transient" });
    const firstRun = await runReminderWorker(admin, { now, origin: "https://clinic.example.test" });
    expect(firstRun.created).toBeGreaterThanOrEqual(1);

    // Not asserting an exact attempt_count: runReminderWorker's own
    // retryPendingNotifications sweep (called at the end of the same run,
    // see lib/appointments/reminders.ts) can pick up and re-attempt the
    // job it just created moments earlier within this very call, so more
    // than one failed attempt can already be recorded after a single
    // firstRun -- what matters is it's still retryable, not exhausted.
    const { data: jobBefore } = await owner.client
      .from("notification_jobs")
      .select("status, attempt_count")
      .eq("appointment_id", failingId)
      .eq("notification_type", "reminder_24h")
      .single();
    expect(jobBefore?.status).toBe("pending");
    expect(jobBefore?.attempt_count).toBeGreaterThanOrEqual(1);
    expect(jobBefore?.attempt_count).toBeLessThan(5);

    vi.spyOn(emailModule, "sendEmail").mockResolvedValue({ ok: true, providerMessageId: "msg_retry" });
    const secondRun = await runReminderWorker(admin, { now, origin: "https://clinic.example.test" });
    expect(secondRun.retried).toBeGreaterThanOrEqual(1);

    const { data: jobAfter } = await owner.client
      .from("notification_jobs")
      .select("status")
      .eq("appointment_id", failingId)
      .eq("notification_type", "reminder_24h")
      .single();
    expect(jobAfter?.status).toBe("sent");
  });
});
