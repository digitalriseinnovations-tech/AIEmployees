import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeAvailableSlots } from "@/lib/appointments/availability";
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
  createTestLocation,
  createTestService,
  createTestResource,
  createTestAvailabilityRule,
  createTestContact,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

// Requires a real Supabase project. This is "the first complete booking
// flow" this sprint set out to prove -- one seeded clinic, availability
// computed for real, then hold -> confirm -> reschedule -> cancel, checking
// every side-effect table (appointments, appointment_events, audit_events,
// notification_jobs) at each step, not just the RPC's own return value.
describe("Full booking flow: availability -> hold -> confirm -> reschedule -> cancel", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;

  const TEST_DATE = "2026-10-05"; // a Monday
  let CONTACT_ID: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-e2e-flow");
    business = await createTestBusiness("E2E Flow Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    CONTACT_ID = (await createTestContact(business.id, { name: "Sarah Miller" })).id;

    const location = await createTestLocation(business.id, { timezone: "UTC" });
    const service = await createTestService(business.id, location.id, { durationMinutes: 30 });
    const resource = await createTestResource(business.id, location.id);
    serviceId = service.id;
    resourceId = resource.id;

    const admin = createAdminClient();
    await admin.from("resource_services").insert({
      business_id: business.id,
      resource_id: resource.id,
      service_id: service.id,
    });
    await createTestAvailabilityRule(business.id, resource.id, {
      dayOfWeek: new Date(`${TEST_DATE}T12:00:00Z`).getUTCDay(),
      startTime: "09:00",
      endTime: "17:00",
    });
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
  });

  it("completes the full journey with every side-effect table correct at each step", async () => {
    // 1. Availability
    const slots = await computeAvailableSlots(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      dateFrom: new Date(`${TEST_DATE}T00:00:00Z`),
      dateTo: new Date(`${TEST_DATE}T23:59:59Z`),
      now: new Date("2026-09-01T00:00:00Z"),
    });
    expect(slots.length).toBeGreaterThan(0);
    const chosenSlot = slots[0];

    // 2. Hold
    const holdResult = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: chosenSlot.startsAt,
    });
    expect(holdResult.ok).toBe(true);
    if (!holdResult.ok) return;
    const appointmentId = holdResult.value.appointmentId;

    const admin = createAdminClient();
    {
      const { data: appt } = await admin.from("appointments").select("status").eq("id", appointmentId).single();
      expect(appt?.status).toBe("held");
    }

    // 3. Confirm
    const confirmResult = await confirmAppointmentHold(owner.client, { appointmentId, contactId: CONTACT_ID });
    expect(confirmResult.ok).toBe(true);
    {
      const { data: appt } = await admin
        .from("appointments")
        .select("status, contact_id")
        .eq("id", appointmentId)
        .single();
      expect(appt?.status).toBe("confirmed");
      expect(appt?.contact_id).toBe(CONTACT_ID);

      const { data: notifications } = await admin
        .from("notification_jobs")
        .select("notification_type, status")
        .eq("appointment_id", appointmentId);
      expect(notifications).toHaveLength(1);
      expect(notifications?.[0]).toMatchObject({ notification_type: "confirmation", status: "pending" });
    }

    // 4. Reschedule
    const newStartsAt = new Date(new Date(chosenSlot.startsAt).getTime() + 60 * 60 * 1000).toISOString();
    const rescheduleResult = await requestAppointmentReschedule(owner.client, { appointmentId, newStartsAt });
    expect(rescheduleResult.ok).toBe(true);
    {
      const { data: appt } = await admin.from("appointments").select("status, starts_at").eq("id", appointmentId).single();
      expect(appt?.status).toBe("confirmed");
      expect(new Date(appt!.starts_at).toISOString()).toBe(newStartsAt);

      const { data: notifications } = await admin
        .from("notification_jobs")
        .select("notification_type")
        .eq("appointment_id", appointmentId)
        .eq("notification_type", "reschedule");
      expect(notifications).toHaveLength(1);
    }

    // 5. Cancel
    const cancelResult = await cancelAppointment(owner.client, { appointmentId, reason: "no longer needed" });
    expect(cancelResult.ok).toBe(true);
    {
      const { data: appt } = await admin.from("appointments").select("status").eq("id", appointmentId).single();
      expect(appt?.status).toBe("cancelled");

      const { data: notifications } = await admin
        .from("notification_jobs")
        .select("notification_type")
        .eq("appointment_id", appointmentId)
        .eq("notification_type", "cancellation");
      expect(notifications).toHaveLength(1);
    }

    // Final check: the complete, correctly-ordered appointment_events trail.
    const { data: events } = await admin
      .from("appointment_events")
      .select("event_type")
      .eq("appointment_id", appointmentId)
      .order("created_at");
    expect(events?.map((e) => e.event_type)).toEqual([
      "appointment.held",
      "appointment.confirmed",
      "appointment.reschedule_requested",
      "appointment.rescheduled",
      "appointment.cancellation_requested",
      "appointment.cancelled",
    ]);

    // And the platform-wide audit_events trail has one matching entry per
    // transition (business-level activity log, distinct from and
    // complementary to appointment_events -- see docs/10-Database.md
    // "Logging table shape").
    const { data: auditRows } = await admin
      .from("audit_events")
      .select("event_type, metadata")
      .eq("business_id", business.id)
      .in("event_type", [
        "appointment.held",
        "appointment.confirmed",
        "appointment.rescheduled",
        "appointment.cancelled",
      ]);
    const matchingAuditEventTypes = (auditRows ?? [])
      .filter((r) => (r.metadata as Record<string, unknown>)?.appointment_id === appointmentId)
      .map((r) => r.event_type)
      .sort();
    expect(matchingAuditEventTypes).toEqual(
      ["appointment.cancelled", "appointment.confirmed", "appointment.held", "appointment.rescheduled"].sort(),
    );
  });
});
