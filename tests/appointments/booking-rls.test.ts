import { describe, expect, it, beforeAll, afterAll } from "vitest";
import {
  holdAppointmentSlot,
  confirmAppointmentHold,
  requestAppointmentReschedule,
  cancelAppointment,
} from "@/lib/appointments/booking";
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

// Requires a real Supabase project. Three shared users / two businesses
// for the whole file, same rate-limit discipline as
// tests/appointments/rls.test.ts (T-005).
describe("Booking RPCs: tenant isolation and role restriction", () => {
  let ownerA: TestUser;
  let memberA: TestUser;
  let ownerB: TestUser;
  let businessA: TestBusiness;
  let businessB: TestBusiness;
  let serviceIdA: string;
  let resourceIdA: string;
  let contactIdA: string;

  beforeAll(async () => {
    ownerA = await createTestUser("owner-a-booking-rls");
    memberA = await createTestUser("member-a-booking-rls");
    ownerB = await createTestUser("owner-b-booking-rls");
    businessA = await createTestBusiness("Booking RLS Business A");
    businessB = await createTestBusiness("Booking RLS Business B");
    await createMembership(businessA.id, ownerA.id, "owner", "active");
    await createMembership(businessA.id, memberA.id, "member", "active");
    await createMembership(businessB.id, ownerB.id, "owner", "active");

    const setup = await createBookableAppointmentDomainSetup(businessA.id);
    serviceIdA = setup.service.id;
    resourceIdA = setup.resource.id;
    contactIdA = (await createTestContact(businessA.id)).id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(ownerA.id);
    await cleanupTestUser(memberA.id);
    await cleanupTestUser(ownerB.id);
  });

  it("Business B's owner cannot hold a slot against Business A's resource", async () => {
    const result = await holdAppointmentSlot(ownerB.client, {
      businessId: businessA.id,
      serviceId: serviceIdA,
      resourceId: resourceIdA,
      startsAt: "2026-10-10T09:00:00Z",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
  });

  it("Business A's plain member (not owner/admin) CAN hold, confirm, reschedule, and cancel -- booking is an operational action, not configuration", async () => {
    const holdResult = await holdAppointmentSlot(memberA.client, {
      businessId: businessA.id,
      serviceId: serviceIdA,
      resourceId: resourceIdA,
      startsAt: "2026-10-11T09:00:00Z",
    });
    expect(holdResult.ok).toBe(true);
    if (!holdResult.ok) return;

    const confirmResult = await confirmAppointmentHold(memberA.client, {
      appointmentId: holdResult.value.appointmentId,
      contactId: contactIdA,
    });
    expect(confirmResult.ok).toBe(true);

    const rescheduleResult = await requestAppointmentReschedule(memberA.client, {
      appointmentId: holdResult.value.appointmentId,
      newStartsAt: "2026-10-11T13:00:00Z",
    });
    expect(rescheduleResult.ok).toBe(true);

    const cancelResult = await cancelAppointment(memberA.client, {
      appointmentId: holdResult.value.appointmentId,
    });
    expect(cancelResult.ok).toBe(true);
  });

  it("Business B's owner cannot confirm, reschedule, or cancel Business A's appointment", async () => {
    const holdResult = await holdAppointmentSlot(ownerA.client, {
      businessId: businessA.id,
      serviceId: serviceIdA,
      resourceId: resourceIdA,
      startsAt: "2026-10-12T09:00:00Z",
    });
    expect(holdResult.ok).toBe(true);
    if (!holdResult.ok) return;
    const appointmentId = holdResult.value.appointmentId;

    const confirmAsB = await confirmAppointmentHold(ownerB.client, { appointmentId, contactId: crypto.randomUUID() });
    expect(confirmAsB.ok).toBe(false);
    if (!confirmAsB.ok) expect(confirmAsB.reason).toBe("not_permitted");

    // Confirm for real (as the legitimate owner) so reschedule/cancel-as-B can be tested against a confirmed row.
    const confirmAsA = await confirmAppointmentHold(ownerA.client, { appointmentId, contactId: contactIdA });
    expect(confirmAsA.ok).toBe(true);

    const rescheduleAsB = await requestAppointmentReschedule(ownerB.client, {
      appointmentId,
      newStartsAt: "2026-10-12T13:00:00Z",
    });
    expect(rescheduleAsB.ok).toBe(false);
    if (!rescheduleAsB.ok) expect(rescheduleAsB.reason).toBe("not_permitted");

    const cancelAsB = await cancelAppointment(ownerB.client, { appointmentId });
    expect(cancelAsB.ok).toBe(false);
    if (!cancelAsB.ok) expect(cancelAsB.reason).toBe("not_permitted");
  });

  it("an unauthenticated-equivalent caller (no membership anywhere) cannot hold a slot", async () => {
    const outsider = await createTestUser("outsider-booking-rls");
    const result = await holdAppointmentSlot(outsider.client, {
      businessId: businessA.id,
      serviceId: serviceIdA,
      resourceId: resourceIdA,
      startsAt: "2026-10-13T09:00:00Z",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
    await cleanupTestUser(outsider.id);
  });
});
