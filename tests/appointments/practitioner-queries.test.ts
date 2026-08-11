import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { holdAppointmentSlot, confirmAppointmentHold, requestAppointmentReschedule, cancelAppointment } from "@/lib/appointments/booking";
import { fetchLinkedResource, fetchPractitionerSchedule } from "@/lib/appointments/workspace/practitioner-queries";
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

function hoursFromNow(now: Date, hours: number): string {
  return new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();
}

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

describe("fetchLinkedResource", () => {
  let owner: TestUser;
  let practitioner: TestUser;
  let business: TestBusiness;
  let resourceId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-practitioner-linked");
    practitioner = await createTestUser("practitioner-linked");
    business = await createTestBusiness("Linked Resource Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    await createMembership(business.id, practitioner.id, "member", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    resourceId = setup.resource.id;

    const admin = createAdminClient();
    const { error } = await admin.from("resources").update({ linked_user_id: practitioner.id }).eq("id", resourceId);
    if (error) throw new Error(`Failed to link resource: ${error.message}`);
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
    await cleanupTestUser(practitioner.id);
  });

  it("resolves the resource linked to the signed-in user", async () => {
    const linked = await fetchLinkedResource(practitioner.client, business.id, practitioner.id);
    expect(linked?.id).toBe(resourceId);
  });

  it("returns null for a user with no linked resource", async () => {
    const linked = await fetchLinkedResource(owner.client, business.id, owner.id);
    expect(linked).toBeNull();
  });
});

describe("fetchPractitionerSchedule", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let locationId: string;
  let contactId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-practitioner-schedule");
    business = await createTestBusiness("Practitioner Schedule Clinic");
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

  it("splits confirmed appointments into today/upcoming/nextAppointment, and marks a past-end confirmed appointment as late", async () => {
    const now = new Date();
    const lateId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, -1));
    const nextId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 1));
    const laterId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 2));

    const schedule = await fetchPractitionerSchedule(owner.client, business.id, resourceId, now);

    const late = schedule.today.find((a) => a.id === lateId);
    expect(late?.isLate).toBe(true);

    expect(schedule.nextAppointment?.id).toBe(nextId);
    expect(schedule.upcoming.map((a) => a.id)).toEqual([nextId, laterId]);
  });

  it("marks an appointment wasRescheduled after a reschedule, and surfaces a cancellation in recentCancellations", async () => {
    const now = new Date();
    const rescheduledId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 3));
    const rescheduleResult = await requestAppointmentReschedule(owner.client, {
      appointmentId: rescheduledId,
      newStartsAt: hoursFromNow(now, 4),
    });
    expect(rescheduleResult.ok).toBe(true);

    const cancelledId = await bookConfirmed(owner.client, business.id, serviceId, resourceId, contactId, hoursFromNow(now, 5));
    const cancelResult = await cancelAppointment(owner.client, { appointmentId: cancelledId });
    expect(cancelResult.ok).toBe(true);

    const schedule = await fetchPractitionerSchedule(owner.client, business.id, resourceId, now);

    const rescheduled = [...schedule.today, ...schedule.upcoming].find((a) => a.id === rescheduledId);
    expect(rescheduled?.wasRescheduled).toBe(true);
    expect(schedule.recentCancellations.some((c) => c.appointmentId === cancelledId)).toBe(true);
  });

  it("never includes another resource's appointments", async () => {
    const otherResource = await createTestResource(business.id, locationId, { name: "Other Practitioner" });

    const now = new Date();
    const schedule = await fetchPractitionerSchedule(owner.client, business.id, otherResource.id, now);
    expect(schedule.today).toEqual([]);
    expect(schedule.upcoming).toEqual([]);
    expect(schedule.nextAppointment).toBeNull();
  });
});
