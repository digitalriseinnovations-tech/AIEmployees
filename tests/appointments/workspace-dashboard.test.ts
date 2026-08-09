import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  holdAppointmentSlot,
  confirmAppointmentHold,
  cancelAppointment,
  requestAppointmentReschedule,
  markAppointmentCompleted,
  markAppointmentNoShow,
} from "@/lib/appointments/booking";
import { computeDashboard } from "@/lib/appointments/workspace/dashboard";
import type { Period } from "@/lib/appointments/workspace/period";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createBookableAppointmentDomainSetup,
  createTestResource,
  createTestAvailabilityRule,
  createTestContact,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

// Clamps an offset from `now` so the resulting instant never crosses a UTC
// calendar-day boundary -- computeTodayPanel scopes "today" to
// [startOfDay(now), endOfDay(now)) in UTC, so an unclamped offset (e.g.
// "+5 hours") would intermittently place the appointment on the wrong side
// of midnight and make the test flaky depending on when it happens to run.
function withinTodayUtc(now: Date, offsetMs: number): string {
  const startOfDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const endOfDay = startOfDay + 86_400_000 - 1000;
  const target = now.getTime() + offsetMs;
  return new Date(Math.min(Math.max(target, startOfDay), endOfDay)).toISOString();
}

// A fixed UTC time on `now`'s calendar date -- unlike withinTodayUtc, this
// never needs clamping (it's unconditionally inside [startOfDay, endOfDay)),
// so distinct (hour, minute) pairs are guaranteed distinct instants. Used
// where a test needs several same-day appointments that must never collide
// with each other, rather than a specific position relative to `now`.
function fixedTodayTime(now: Date, hour: number, minute: number): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, minute, 0)).toISOString();
}

async function bookConfirmed(
  client: TestUser["client"],
  businessId: string,
  serviceId: string,
  resourceId: string,
  contactId: string,
  startsAt: string,
  overrides: { patientType?: "new_patient" | "existing_patient" } = {},
) {
  const holdResult = await holdAppointmentSlot(client, {
    businessId,
    serviceId,
    resourceId,
    startsAt,
    patientType: overrides.patientType,
  });
  if (!holdResult.ok) throw new Error(`Setup hold failed: ${holdResult.reason}`);
  const confirmResult = await confirmAppointmentHold(client, { appointmentId: holdResult.value.appointmentId, contactId });
  if (!confirmResult.ok) throw new Error(`Setup confirm failed: ${confirmResult.reason}`);
  return holdResult.value.appointmentId;
}

describe("computeDashboard: KPIs, rates, and doctor performance", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let contactId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-dashboard");
    business = await createTestBusiness("Dashboard Clinic");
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

  it("counts each real status exactly once and computes completion/cancellation/no-show rates -- never inferring an outcome from elapsed time", async () => {
    const period: Period = { from: new Date("2026-09-10T00:00:00Z"), to: new Date("2026-09-11T00:00:00Z"), label: "test" };

    const completedId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-10T09:00:00Z", {
      patientType: "new_patient",
    });
    const cancelledId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-10T10:00:00Z", {
      patientType: "new_patient",
    });
    const noShowId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-10T11:00:00Z", {
      patientType: "existing_patient",
    });
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-10T12:00:00Z", {
      patientType: "existing_patient",
    });

    const completeResult = await markAppointmentCompleted(owner.client, { appointmentId: completedId });
    expect(completeResult.ok).toBe(true);
    const cancelResult = await cancelAppointment(owner.client, { appointmentId: cancelledId });
    expect(cancelResult.ok).toBe(true);
    const noShowResult = await markAppointmentNoShow(owner.client, { appointmentId: noShowId });
    expect(noShowResult.ok).toBe(true);

    const dashboard = await computeDashboard(owner.client, business.id, period, {}, new Date("2026-09-10T18:00:00Z"));

    expect(dashboard.kpis.total).toBe(4);
    expect(dashboard.kpis.confirmed).toBe(1);
    expect(dashboard.kpis.completed).toBe(1);
    expect(dashboard.kpis.cancelled).toBe(1);
    expect(dashboard.kpis.noShow).toBe(1);
    expect(dashboard.kpis.newPatient).toBe(2);
    expect(dashboard.kpis.existingPatient).toBe(2);
    expect(dashboard.kpis.completionRate).toBeCloseTo(0.25);
    expect(dashboard.kpis.cancellationRate).toBeCloseTo(0.25);
    expect(dashboard.kpis.noShowRate).toBeCloseTo(0.25);
    expect(dashboard.patientSplit).toEqual({ newPatient: 2, existingPatient: 2, unspecified: 0 });

    const row = dashboard.doctorPerformance.find((r) => r.resourceId === resourceId);
    expect(row).toBeDefined();
    expect(row?.total).toBe(4);
    expect(row?.completed).toBe(1);
    expect(row?.cancelled).toBe(1);
    expect(row?.noShow).toBe(1);
    expect(row?.mostBookedService).not.toBeNull();
    expect(row?.utilisationPercent).not.toBeNull();
  });

  it("counts a reschedule via appointment_events, not the resulting status", async () => {
    // rescheduled is event-sourced by the event's created_at (real wall-clock
    // time, since the reschedule happens "now" in the test run), while
    // total/confirmed are scoped by the appointment's starts_at -- the period
    // here spans "now" so both land in the same window.
    const now = new Date();
    const period: Period = { from: new Date(now.getTime() - 3_600_000), to: new Date(now.getTime() + 2 * 86_400_000), label: "test" };
    const appointmentId = await bookConfirmed(
      owner.client,
      business.id,
      serviceId,
      resourceId,
      contactId,
      new Date(now.getTime() + 86_400_000).toISOString(),
    );

    const rescheduleResult = await requestAppointmentReschedule(owner.client, {
      appointmentId,
      newStartsAt: new Date(now.getTime() + 90_000_000).toISOString(),
    });
    expect(rescheduleResult.ok).toBe(true);

    const dashboard = await computeDashboard(owner.client, business.id, period, {}, now);
    expect(dashboard.kpis.total).toBe(1);
    expect(dashboard.kpis.confirmed).toBe(1); // rescheduled appointments end up confirmed again
    expect(dashboard.kpis.rescheduled).toBe(1);

    const row = dashboard.doctorPerformance.find((r) => r.resourceId === resourceId);
    expect(row?.rescheduled).toBe(1);
  });

  it("filters by resourceId and serviceId", async () => {
    const period: Period = { from: new Date("2026-09-12T00:00:00Z"), to: new Date("2026-09-13T00:00:00Z"), label: "test" };
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-12T09:00:00Z");

    const scoped = await computeDashboard(owner.client, business.id, period, { resourceId: crypto.randomUUID() });
    expect(scoped.kpis.total).toBe(0);

    const matching = await computeDashboard(owner.client, business.id, period, { resourceId, serviceId });
    expect(matching.kpis.total).toBe(1);
  });
});

describe("computeDashboard: today's operational panel", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let resourceId2: string;
  let contactId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-dashboard-today");
    business = await createTestBusiness("Dashboard Today Panel Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
    const contact = await createTestContact(business.id);
    contactId = contact.id;

    // A second, independently-bookable resource -- keeps the
    // reschedule/cancel/new-patient tests below on a resource entirely
    // separate from the past/future "requiring attention" test, so their
    // same-day appointment times can never collide via the exclusion
    // constraint regardless of what time this file happens to run.
    const resource2 = await createTestResource(business.id, setup.location.id, { name: "Second Resource" });
    resourceId2 = resource2.id;
    const admin = createAdminClient();
    const { error: linkError } = await admin
      .from("resource_services")
      .insert({ business_id: business.id, resource_id: resourceId2, service_id: serviceId });
    if (linkError) throw new Error(`Failed to link second resource to service: ${linkError.message}`);
    for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek++) {
      await createTestAvailabilityRule(business.id, resourceId2, { dayOfWeek });
    }
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
  });

  it("never treats a confirmed appointment as completed just because its time has passed -- it surfaces as 'requiring attention' until a real status is set, while a confirmed FUTURE appointment surfaces as 'next appointment'", async () => {
    const now = new Date();
    const pastStartsAt = withinTodayUtc(now, -3 * 60 * 60 * 1000);
    const futureStartsAt = withinTodayUtc(now, 3 * 60 * 60 * 1000);

    const pastAppointmentId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, pastStartsAt);
    const futureAppointmentId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, futureStartsAt);

    const before = await computeDashboard(
      owner.client,
      business.id,
      { from: new Date(now.getTime() - 86_400_000), to: new Date(now.getTime() + 86_400_000), label: "test" },
      {},
      now,
    );

    expect(before.today.appointmentsRequiringAttention.some((a) => a.id === pastAppointmentId)).toBe(true);
    expect(before.today.nextAppointment?.id).toBe(futureAppointmentId);
    expect(before.today.doctorsWorkingToday.some((d) => d.resourceId === resourceId)).toBe(true);

    // Staff explicitly resolves it -- only then does it stop "requiring attention".
    const completeResult = await markAppointmentCompleted(owner.client, { appointmentId: pastAppointmentId });
    expect(completeResult.ok).toBe(true);

    const after = await computeDashboard(
      owner.client,
      business.id,
      { from: new Date(now.getTime() - 86_400_000), to: new Date(now.getTime() + 86_400_000), label: "test" },
      {},
      now,
    );
    expect(after.today.appointmentsRequiringAttention.some((a) => a.id === pastAppointmentId)).toBe(false);
    expect(after.today.completedToday).toBeGreaterThanOrEqual(1);
  });

  it("surfaces a same-day reschedule in rescheduledToday and recentReschedules, and a cancellation in recentCancellations", async () => {
    const now = new Date();
    const appointmentId = await bookConfirmed(
      owner.client,
      business.id,
      serviceId,
      resourceId2,
      contactId,
      fixedTodayTime(now, 9, 0),
    );
    const rescheduleResult = await requestAppointmentReschedule(owner.client, {
      appointmentId,
      newStartsAt: fixedTodayTime(now, 9, 30),
    });
    expect(rescheduleResult.ok).toBe(true);

    const cancelId = await bookConfirmed(
      owner.client,
      business.id,
      serviceId,
      resourceId2,
      contactId,
      fixedTodayTime(now, 10, 0),
    );
    const cancelResult = await cancelAppointment(owner.client, { appointmentId: cancelId, reason: "Patient request" });
    expect(cancelResult.ok).toBe(true);

    const dashboard = await computeDashboard(
      owner.client,
      business.id,
      { from: new Date(now.getTime() - 86_400_000), to: new Date(now.getTime() + 86_400_000), label: "test" },
      {},
      now,
    );

    expect(dashboard.today.rescheduledToday).toBeGreaterThanOrEqual(1);
    expect(dashboard.today.recentReschedules.some((e) => e.appointmentId === appointmentId)).toBe(true);
    expect(dashboard.today.recentCancellations.some((e) => e.appointmentId === cancelId && e.reason === "Patient request")).toBe(
      true,
    );
  });

  it("surfaces a same-day new-patient appointment in newPatientAppointmentsToday", async () => {
    const now = new Date();
    const appointmentId = await bookConfirmed(
      owner.client,
      business.id,
      serviceId,
      resourceId2,
      contactId,
      fixedTodayTime(now, 10, 30),
      { patientType: "new_patient" },
    );

    const dashboard = await computeDashboard(
      owner.client,
      business.id,
      { from: new Date(now.getTime() - 86_400_000), to: new Date(now.getTime() + 86_400_000), label: "test" },
      {},
      now,
    );

    expect(dashboard.today.newPatientAppointmentsToday.some((a) => a.id === appointmentId)).toBe(true);
  });
});
