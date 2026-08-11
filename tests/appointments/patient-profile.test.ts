import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { holdAppointmentSlot, confirmAppointmentHold, cancelAppointment, markAppointmentNoShow } from "@/lib/appointments/booking";
import { fetchPatientProfile } from "@/lib/appointments/workspace/patient-profile";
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

describe("fetchPatientProfile", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let locationId: string;
  let contactId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-patient-profile");
    business = await createTestBusiness("Patient Profile Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
    locationId = setup.location.id;
    const contact = await createTestContact(business.id, { name: "Jamie Patient" });
    contactId = contact.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
  });

  it("returns null for a contact that does not exist in this business", async () => {
    const otherBusiness = await createTestBusiness("Unrelated Patient Profile Clinic");
    const otherContact = await createTestContact(otherBusiness.id);
    const profile = await fetchPatientProfile(owner.client, business.id, otherContact.id);
    expect(profile).toBeNull();
    await cleanupTestBusiness(otherBusiness.id);
  });

  it("a brand-new patient with one appointment is not returning, and has no cancellations/no-shows", async () => {
    const now = new Date();
    const appointmentId = await bookConfirmed(
      owner.client,
      business.id,
      serviceId,
      resourceId,
      contactId,
      new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
    );

    const profile = await fetchPatientProfile(owner.client, business.id, contactId);
    expect(profile?.isReturningPatient).toBe(false);
    expect(profile?.totalAppointments).toBe(1);
    expect(profile?.nextAppointment?.id).toBe(appointmentId);
    expect(profile?.cancelledCount).toBe(0);
    expect(profile?.noShowCount).toBe(0);
  });

  it("becomes a returning patient after a second real appointment, and tracks cancelled/no-show counts and preferred practitioner/service", async () => {
    const now = new Date();
    const secondResource = await createTestResource(business.id, locationId, { name: "Second Practitioner" });
    await createTestAvailabilityRule(business.id, secondResource.id, { dayOfWeek: now.getUTCDay() });
    const secondService = await createTestService(business.id, locationId, { name: "Follow-up" });
    const admin = createAdminClient();
    await admin.from("resource_services").insert({ business_id: business.id, resource_id: secondResource.id, service_id: secondService.id });

    // Two more bookings on the SAME (primary) resource/service, so it stays
    // the clear mode -- plus one on the second resource/service, which
    // should never overtake the majority.
    const cancelledId = await bookConfirmed(
      owner.client,
      business.id,
      serviceId,
      resourceId,
      contactId,
      new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString(),
    );
    expect((await cancelAppointment(owner.client, { appointmentId: cancelledId })).ok).toBe(true);

    const noShowId = await bookConfirmed(
      owner.client,
      business.id,
      serviceId,
      resourceId,
      contactId,
      new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString(),
    );
    expect((await markAppointmentNoShow(owner.client, { appointmentId: noShowId })).ok).toBe(true);

    await bookConfirmed(
      owner.client,
      business.id,
      secondService.id,
      secondResource.id,
      contactId,
      new Date(now.getTime() + 4 * 60 * 60 * 1000).toISOString(),
    );

    const profile = await fetchPatientProfile(owner.client, business.id, contactId);
    expect(profile?.isReturningPatient).toBe(true);
    expect(profile?.totalAppointments).toBeGreaterThanOrEqual(4); // includes the appointment from the previous test
    expect(profile?.cancelledCount).toBe(1);
    expect(profile?.noShowCount).toBe(1);
    expect(profile?.preferredPractitioner?.resourceId).toBe(resourceId);
    expect(profile?.preferredService?.serviceId).toBe(serviceId);
  });

  it("never surfaces medical history, diagnosis, insurance, or prescription data -- the profile shape has no such fields", async () => {
    const profile = await fetchPatientProfile(owner.client, business.id, contactId);
    expect(profile).not.toHaveProperty("diagnosis");
    expect(profile).not.toHaveProperty("insurance");
    expect(profile).not.toHaveProperty("prescriptions");
    expect(profile).not.toHaveProperty("medicalHistory");
  });
});
