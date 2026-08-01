import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeAppointmentReadiness } from "@/lib/appointments/readiness";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createTestLocation,
  createTestService,
  createTestResource,
  createTestAvailabilityRule,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

// Tests run in file order (this project's convention, matching
// docs/implementation's existing suites) and deliberately build on each
// other's state one step at a time, since "readiness" is inherently a
// function of accumulating configuration. Every resource/service/location
// id is tracked explicitly in scoped variables -- never re-queried via an
// ambiguous "first row, no ORDER BY" select, since more than one resource
// exists in this business from the third test onward.
describe("computeAppointmentReadiness", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let locationId: string;
  let serviceId: string;
  let bookableResourceId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-readiness");
    business = await createTestBusiness("Readiness Test Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
  });

  it("is 'configuring' with nothing set up, and every checklist item is false", async () => {
    const readiness = await computeAppointmentReadiness(owner.client, business.id);
    expect(readiness.status).toBe("configuring");
    expect(Object.values(readiness.checklist).every((v) => v === false)).toBe(true);
  });

  it("stays 'configuring' once a location, service, and a bookable resource exist but nothing is connected", async () => {
    const location = await createTestLocation(business.id);
    const service = await createTestService(business.id, location.id);
    const bookableResource = await createTestResource(business.id, location.id, { name: "Bookable" });
    locationId = location.id;
    serviceId = service.id;
    bookableResourceId = bookableResource.id;

    const readiness = await computeAppointmentReadiness(owner.client, business.id);
    expect(readiness.status).toBe("configuring");
    expect(readiness.checklist.hasActiveLocation).toBe(true);
    expect(readiness.checklist.hasActiveService).toBe(true);
    expect(readiness.checklist.hasActiveResource).toBe(true);
    expect(readiness.checklist.hasCapabilityMapping).toBe(false);
    expect(readiness.checklist.hasValidAvailability).toBe(false);
  });

  it("stays 'configuring' when a capability mapping exists but no availability rule does yet", async () => {
    const admin = createAdminClient();
    await admin
      .from("resource_services")
      .insert({ business_id: business.id, resource_id: bookableResourceId, service_id: serviceId });

    const readiness = await computeAppointmentReadiness(owner.client, business.id);
    expect(readiness.status).toBe("configuring");
    expect(readiness.checklist.hasCapabilityMapping).toBe(true);
    expect(readiness.checklist.hasValidAvailability).toBe(false);
  });

  it("stays 'configuring' when availability exists only for a DIFFERENT resource that has no capability mapping (not bookable)", async () => {
    const admin = createAdminClient();
    const { data: unconnectedResource } = await admin
      .from("resources")
      .insert({ business_id: business.id, location_id: locationId, name: "Unconnected", resource_type: "person" })
      .select("id")
      .single();
    await createTestAvailabilityRule(business.id, unconnectedResource!.id, { dayOfWeek: 2 });

    const readiness = await computeAppointmentReadiness(owner.client, business.id);
    // The bookable resource still has no availability rule of its own, and
    // this new rule belongs to a non-bookable resource -- must stay
    // "configuring".
    expect(readiness.status).toBe("configuring");
    expect(readiness.checklist.hasValidAvailability).toBe(false);
  });

  it("stays 'configuring' when the bookable resource's own availability rule exists, but the resource is INACTIVE", async () => {
    const admin = createAdminClient();
    await createTestAvailabilityRule(business.id, bookableResourceId, { dayOfWeek: 3 });
    await admin.from("resources").update({ is_active: false }).eq("id", bookableResourceId);

    const readiness = await computeAppointmentReadiness(owner.client, business.id);
    expect(readiness.status).toBe("configuring");
    // hasActiveResource stays true regardless (the "Unconnected" resource
    // from the previous test is still active) -- what this test actually
    // checks is that the bookable resource's OWN availability rule does
    // not count toward readiness while that resource itself is inactive.
    expect(readiness.checklist.hasValidAvailability).toBe(false);

    // Restore for the final "ready" test.
    await admin.from("resources").update({ is_active: true }).eq("id", bookableResourceId);
  });

  it("becomes 'ready' only once a complete, valid, active, connected setup exists", async () => {
    const readiness = await computeAppointmentReadiness(owner.client, business.id);
    expect(readiness.status).toBe("ready");
    expect(readiness.checklist).toEqual({
      hasActiveLocation: true,
      hasActiveService: true,
      hasActiveResource: true,
      hasCapabilityMapping: true,
      hasValidAvailability: true,
    });
  });
});
