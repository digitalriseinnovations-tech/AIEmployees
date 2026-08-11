import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { holdAppointmentSlot, confirmAppointmentHold, markAppointmentCompleted } from "@/lib/appointments/booking";
import { computeDashboard } from "@/lib/appointments/workspace/dashboard";
import type { Period } from "@/lib/appointments/workspace/period";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createBookableAppointmentDomainSetup,
  createTestResource,
  createTestService,
  createTestAvailabilityRule,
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

describe("computeDashboard: insights (T-010)", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let locationId: string;
  let contactId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-dashboard-insights");
    business = await createTestBusiness("Dashboard Insights Clinic");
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

  it("conversionRate counts every booking attempt (including one never confirmed) against real outcomes", async () => {
    const period: Period = { from: new Date("2026-09-10T00:00:00Z"), to: new Date("2026-09-11T00:00:00Z"), label: "test" };

    await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-10T09:00:00Z");
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-10T10:00:00Z");
    // A hold that is never confirmed -- a real booking ATTEMPT, but never a
    // real outcome, so it should count in the funnel's denominator only.
    const holdOnly = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-09-10T11:00:00Z",
    });
    expect(holdOnly.ok).toBe(true);

    const dashboard = await computeDashboard(owner.client, business.id, period, {}, new Date("2026-09-10T18:00:00Z"));
    expect(dashboard.insights.conversionRate).toBeCloseTo(2 / 3);
  });

  it("upcomingCount only counts confirmed appointments still in the future relative to `now`", async () => {
    const period: Period = { from: new Date("2026-09-12T00:00:00Z"), to: new Date("2026-09-13T00:00:00Z"), label: "test" };
    const pastId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-12T08:00:00Z");
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-12T14:00:00Z"); // stays confirmed, future

    const completeResult = await markAppointmentCompleted(owner.client, { appointmentId: pastId });
    expect(completeResult.ok).toBe(true);

    const dashboard = await computeDashboard(owner.client, business.id, period, {}, new Date("2026-09-12T10:00:00Z"));
    expect(dashboard.insights.upcomingCount).toBe(1);
  });

  it("topPractitioner and averageAppointmentsPerPractitioner reflect real per-resource counts, and busiestService reflects real per-service counts", async () => {
    const period: Period = { from: new Date("2026-09-14T00:00:00Z"), to: new Date("2026-09-15T00:00:00Z"), label: "test" };
    const secondResource = await createTestResource(business.id, locationId, { name: "Quiet Practitioner" });
    for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek++) {
      await createTestAvailabilityRule(business.id, secondResource.id, { dayOfWeek });
    }
    const admin = createAdminClient();
    await admin.from("resource_services").insert({ business_id: business.id, resource_id: secondResource.id, service_id: serviceId });
    const secondService = await createTestService(business.id, locationId, { name: "Quiet Service" });
    await admin.from("resource_services").insert({ business_id: business.id, resource_id: resourceId, service_id: secondService.id });

    // Busy resource + busy service: 3 appointments. Quiet resource: 1.
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-14T08:00:00Z");
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, "2026-09-14T09:00:00Z");
    await bookConfirmed(owner.client, business.id, secondService.id, resourceId, contactId, "2026-09-14T10:00:00Z");
    await bookConfirmed(owner.client, business.id, serviceId, secondResource.id, contactId, "2026-09-14T08:00:00Z");

    const dashboard = await computeDashboard(owner.client, business.id, period, {}, new Date("2026-09-14T18:00:00Z"));

    expect(dashboard.insights.topPractitioner?.resourceId).toBe(resourceId);
    expect(dashboard.insights.topPractitioner?.total).toBe(3);
    expect(dashboard.insights.averageAppointmentsPerPractitioner).toBeCloseTo(4 / 2); // 4 total / 2 practitioners
    expect(dashboard.insights.busiestService?.serviceId).toBe(serviceId);
    expect(dashboard.insights.busiestService?.count).toBe(3);

    const monday = new Date("2026-09-14T08:00:00Z").getUTCDay();
    expect(dashboard.insights.busiestDayOfWeek?.dayOfWeek).toBe(monday);
    expect(dashboard.insights.busiestDayOfWeek?.count).toBe(4);
  });

  it("patientGrowth distinguishes a genuinely new contact from one with a real appointment before the period started", async () => {
    const returningContact = await createTestContact(business.id, { name: "Returning Patient" });
    const newContact = await createTestContact(business.id, { name: "New Patient" });

    // A real appointment BEFORE the period -- makes returningContact "returning" once the period starts.
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, returningContact.id, "2026-09-15T09:00:00Z");

    const period: Period = { from: new Date("2026-09-16T00:00:00Z"), to: new Date("2026-09-17T00:00:00Z"), label: "test" };
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, returningContact.id, "2026-09-16T09:00:00Z");
    await bookConfirmed(owner.client, business.id, serviceId, resourceId, newContact.id, "2026-09-16T10:00:00Z");

    const dashboard = await computeDashboard(owner.client, business.id, period, {}, new Date("2026-09-16T18:00:00Z"));
    expect(dashboard.insights.patientGrowth.newPatients).toBe(1);
    expect(dashboard.insights.patientGrowth.returningPatients).toBe(1);
  });

  it("averageBookingLeadTimeHours is derived from real starts_at/created_at, never a fixed or fabricated number", async () => {
    const now = new Date();
    const period: Period = { from: new Date(now.getTime() - 3_600_000), to: new Date(now.getTime() + 2 * 86_400_000), label: "test" };
    const leadHours = 30;
    await bookConfirmed(
      owner.client,
      business.id,
      serviceId,
      resourceId,
      contactId,
      new Date(now.getTime() + leadHours * 60 * 60 * 1000).toISOString(),
    );

    const dashboard = await computeDashboard(owner.client, business.id, period, {}, now);
    expect(dashboard.insights.averageBookingLeadTimeHours).not.toBeNull();
    expect(dashboard.insights.averageBookingLeadTimeHours!).toBeGreaterThan(leadHours - 1);
    expect(dashboard.insights.averageBookingLeadTimeHours!).toBeLessThan(leadHours + 1);
  });
});
