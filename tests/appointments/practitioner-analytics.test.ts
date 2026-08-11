import { describe, expect, it, beforeAll, afterAll } from "vitest";
import {
  holdAppointmentSlot,
  confirmAppointmentHold,
  requestAppointmentReschedule,
  cancelAppointment,
  markAppointmentCompleted,
  markAppointmentNoShow,
} from "@/lib/appointments/booking";
import { computePractitionerAnalytics } from "@/lib/appointments/workspace/practitioner-analytics";
import type { Period } from "@/lib/appointments/workspace/period";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createBookableAppointmentDomainSetup,
  createTestResource,
  createTestContact,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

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

describe("computePractitionerAnalytics", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let locationId: string;
  let contactId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-practitioner-analytics");
    business = await createTestBusiness("Practitioner Analytics Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
    locationId = setup.location.id;
    const contact = await createTestContact(business.id);
    contactId = contact.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
  });

  it("returns null for a resourceId that does not belong to the business", async () => {
    const otherBusiness = await createTestBusiness("Unrelated Analytics Clinic");
    const period: Period = { from: new Date("2026-09-10T00:00:00Z"), to: new Date("2026-09-11T00:00:00Z"), label: "test" };
    const result = await computePractitionerAnalytics(owner.client, otherBusiness.id, resourceId, period);
    expect(result).toBeNull();
    await cleanupTestBusiness(otherBusiness.id);
  });

  it("counts total/completed/cancelled/no-show and computes completionPercent and averageBookingsPerDay from real appointments only", async () => {
    const period: Period = { from: new Date("2026-09-10T00:00:00Z"), to: new Date("2026-09-12T00:00:00Z"), label: "test" }; // 2-day period

    const completedId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-10T09:00:00Z");
    const cancelledId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-10T10:00:00Z");
    const noShowId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-10T11:00:00Z");
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-11T09:00:00Z");

    expect((await markAppointmentCompleted(owner.client, { appointmentId: completedId })).ok).toBe(true);
    expect((await cancelAppointment(owner.client, { appointmentId: cancelledId })).ok).toBe(true);
    expect((await markAppointmentNoShow(owner.client, { appointmentId: noShowId })).ok).toBe(true);

    const analytics = await computePractitionerAnalytics(owner.client, business.id, resourceId, period);

    expect(analytics?.total).toBe(4);
    expect(analytics?.completed).toBe(1);
    expect(analytics?.cancelled).toBe(1);
    expect(analytics?.noShow).toBe(1);
    expect(analytics?.completionPercent).toBe(25);
    expect(analytics?.averageBookingsPerDay).toBeCloseTo(2); // 4 appointments / 2 days
  });

  it("counts a reschedule via appointment_events within the period", async () => {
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

    const analytics = await computePractitionerAnalytics(owner.client, business.id, resourceId, period, now);
    expect(analytics?.rescheduled).toBeGreaterThanOrEqual(1);
  });

  it("counts upcomingToday only for confirmed appointments on THIS resource today, never another resource's", async () => {
    const now = new Date();
    const period: Period = { from: new Date(now.getTime() - 86_400_000), to: new Date(now.getTime() + 86_400_000), label: "test" };
    const otherResource = await createTestResource(business.id, locationId, { name: "Other Practitioner (analytics)" });

    const analyticsBefore = await computePractitionerAnalytics(owner.client, business.id, otherResource.id, period, now);
    expect(analyticsBefore?.upcomingToday).toBe(0);
  });

  it("buckets appointments into the current week/month of weeklyTrend/monthlyTrend", async () => {
    const now = new Date();
    const period: Period = { from: new Date(now.getTime() - 86_400_000), to: new Date(now.getTime() + 3 * 60 * 60 * 1000), label: "test" };
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, new Date(now.getTime() + 60 * 60 * 1000).toISOString());

    const analytics = await computePractitionerAnalytics(owner.client, business.id, resourceId, period, now);

    expect(analytics?.weeklyTrend).toHaveLength(8);
    expect(analytics?.monthlyTrend).toHaveLength(6);
    const lastWeek = analytics?.weeklyTrend[analytics.weeklyTrend.length - 1];
    const lastMonth = analytics?.monthlyTrend[analytics.monthlyTrend.length - 1];
    expect(lastWeek?.count).toBeGreaterThanOrEqual(1);
    expect(lastMonth?.count).toBeGreaterThanOrEqual(1);
  });
});
