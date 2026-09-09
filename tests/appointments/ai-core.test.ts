import { describe, expect, it, beforeAll, afterAll } from "vitest";
import {
  lookupClinic,
  listServices,
  listPractitioners,
  listAvailableSlots,
  bookAppointment,
  rescheduleAppointment,
  cancelAppointment,
  lookupAppointment,
} from "@/lib/appointments/ai-core";
import { createTestBusiness, createBookableAppointmentDomainSetup, cleanupTestBusiness, type TestBusiness } from "../setup/fixtures";
import { createAdminClient } from "@/lib/supabase/admin";

// Same "always relative to now, well inside the 60-day booking horizon"
// convention as tests/appointments/public-booking-rpcs.test.ts -- ai-core.ts
// wraps the same public, horizon/notice-enforcing primitives.
function daysFromNow(days: number, hour = 9, minute = 0): string {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

/**
 * ai-core.ts is a thin, deliberately un-clever wrapper around the
 * already-security-reviewed public booking primitives (T-009/T-009.1) --
 * this suite exercises it end-to-end as T-011's future LLM tool layer
 * actually will (lookup clinic -> list services/practitioners/slots -> book
 * -> lookup -> reschedule -> cancel), rather than re-testing every edge
 * case the underlying primitives already have dedicated coverage for.
 */
describe("ai-core.ts: AI Reception readiness layer", () => {
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;

  beforeAll(async () => {
    business = await createTestBusiness("AI Core Clinic");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
  });

  it("lookupClinic resolves a real clinic by slug and returns null for an unknown one", async () => {
    const clinic = await lookupClinic(business.slug);
    expect(clinic?.businessId).toBe(business.id);

    const unknown = await lookupClinic("no-such-clinic-slug");
    expect(unknown).toBeNull();
  });

  it("listServices and listPractitioners reflect the real domain setup, and listPractitioners narrows by serviceId", async () => {
    const services = await listServices(business.slug);
    expect(services.some((s) => s.id === serviceId)).toBe(true);

    const practitioners = await listPractitioners(business.slug);
    expect(practitioners.some((r) => r.id === resourceId)).toBe(true);

    const narrowed = await listPractitioners(business.slug, serviceId);
    expect(narrowed.some((r) => r.id === resourceId)).toBe(true);

    const narrowedToUnknownService = await listPractitioners(business.slug, crypto.randomUUID());
    expect(narrowedToUnknownService).toEqual([]);
  });

  it("listAvailableSlots returns real, server-computed slots for the service", async () => {
    const slots = await listAvailableSlots({
      businessId: business.id,
      serviceId,
      dateFrom: daysFromNow(1),
      dateTo: daysFromNow(5),
    });
    expect(slots.length).toBeGreaterThan(0);
    expect(slots[0]).toHaveProperty("startsAt");
    expect(slots[0]).toHaveProperty("resourceId");
  });

  it("books, looks up, reschedules, and cancels an appointment end-to-end using only the access token for authorization", async () => {
    const bookResult = await bookAppointment({
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: daysFromNow(2),
      contactName: "AI Core Patient",
      contactEmail: `ai-core-patient-${crypto.randomUUID()}@example.test`,
      origin: "http://localhost:3000",
    });
    expect(bookResult.ok).toBe(true);
    if (!bookResult.ok) return;
    const { appointmentId, accessToken } = bookResult.value;

    const lookedUp = await lookupAppointment(appointmentId, accessToken);
    expect(lookedUp?.status).toBe("confirmed");

    // A wrong token must never resolve the appointment.
    const wrongToken = await lookupAppointment(appointmentId, "not-the-real-token");
    expect(wrongToken).toBeNull();

    const rescheduleResult = await rescheduleAppointment({
      appointmentId,
      accessToken,
      newStartsAt: daysFromNow(3),
      origin: "http://localhost:3000",
    });
    expect(rescheduleResult.ok).toBe(true);

    const cancelResult = await cancelAppointment({ appointmentId, accessToken, reason: "Patient request", origin: "http://localhost:3000" });
    expect(cancelResult.ok).toBe(true);

    const afterCancel = await lookupAppointment(appointmentId, accessToken);
    expect(afterCancel?.status).toBe("cancelled");
  });

  it("bookAppointment re-validates availability server-side and rejects a slot that is already taken", async () => {
    const startsAt = daysFromNow(4);
    const first = await bookAppointment({
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt,
      contactName: "First Patient",
      contactEmail: `ai-core-first-${crypto.randomUUID()}@example.test`,
      origin: "http://localhost:3000",
    });
    expect(first.ok).toBe(true);

    const second = await bookAppointment({
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt,
      contactName: "Second Patient",
      contactEmail: `ai-core-second-${crypto.randomUUID()}@example.test`,
      origin: "http://localhost:3000",
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("slot_conflict");
  });

  it("T-014.3 regression: a successful AI-created booking's confirmation job is actually dispatched, not left stranded at attempt_count 0", async () => {
    const admin = createAdminClient();
    const result = await bookAppointment({
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: daysFromNow(5),
      contactName: "Dispatch Regression Patient",
      contactEmail: `ai-core-dispatch-${crypto.randomUUID()}@example.test`,
      origin: "http://localhost:3000",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { data: job } = await admin
      .from("notification_jobs")
      .select("status, attempt_count")
      .eq("appointment_id", result.value.appointmentId)
      .eq("notification_type", "confirmation")
      .single();

    // The exact bug this regresses: before T-014.3, ai-core.ts's
    // bookAppointment() never called dispatchJobByCorrelation at all, so
    // this row stayed at status='pending', attempt_count=0 forever (never
    // even attempted once, so the reminder cron's retry sweep -- which
    // only picks up attempt_count > 0 -- could never rescue it either).
    // A real dispatch attempt (success or a real, retryable failure) always
    // increments attempt_count at least once.
    expect(job?.attempt_count).toBeGreaterThan(0);
  });
});
