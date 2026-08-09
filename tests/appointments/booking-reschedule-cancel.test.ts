import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  holdAppointmentSlot,
  confirmAppointmentHold,
  requestAppointmentReschedule,
  cancelAppointment,
  type BookingResult,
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

// Requires a real Supabase project. One shared owner/business for the file.
describe("request_appointment_reschedule / cancel_appointment", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let contactId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-reschedule-cancel");
    business = await createTestBusiness("Reschedule Cancel Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
    contactId = (await createTestContact(business.id)).id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
  });

  async function holdAndConfirm(startsAt: string) {
    const hold = await holdAppointmentSlot(owner.client, { businessId: business.id, serviceId, resourceId, startsAt });
    if (!hold.ok) throw new Error(`Setup failed: hold returned ${hold.reason}`);
    const confirm = await confirmAppointmentHold(owner.client, {
      appointmentId: hold.value.appointmentId,
      contactId,
    });
    if (!confirm.ok) throw new Error(`Setup failed: confirm returned ${confirm.reason}`);
    return hold.value.appointmentId;
  }

  it("reschedules a confirmed appointment, updating times and recording both audit events with previous times", async () => {
    const appointmentId = await holdAndConfirm("2026-09-01T09:00:00Z");

    const result = await requestAppointmentReschedule(owner.client, {
      appointmentId,
      newStartsAt: "2026-09-01T14:00:00Z",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      // Postgres/PostgREST serializes timestamptz as e.g. "...+00:00", not
      // "...Z" -- normalize through Date before comparing.
      expect(new Date(result.value.startsAt).toISOString()).toBe("2026-09-01T14:00:00.000Z");
    }

    const admin = createAdminClient();
    const { data: appt } = await admin
      .from("appointments")
      .select("status, starts_at")
      .eq("id", appointmentId)
      .single();
    expect(appt?.status).toBe("confirmed");
    expect(new Date(appt!.starts_at).toISOString()).toBe("2026-09-01T14:00:00.000Z");

    const { data: events } = await admin
      .from("appointment_events")
      .select("event_type, previous_starts_at")
      .eq("appointment_id", appointmentId)
      .order("created_at");
    const eventTypes = events?.map((e) => e.event_type);
    expect(eventTypes).toContain("appointment.reschedule_requested");
    expect(eventTypes).toContain("appointment.rescheduled");
    const rescheduledEvent = events?.find((e) => e.event_type === "appointment.rescheduled");
    expect(rescheduledEvent?.previous_starts_at).not.toBeNull();

    const { data: notifications } = await admin
      .from("notification_jobs")
      .select("notification_type")
      .eq("appointment_id", appointmentId)
      .eq("notification_type", "reschedule");
    expect(notifications).toHaveLength(1);
  });

  it("reverts cleanly on a reschedule conflict, leaving the original booking untouched", async () => {
    const appointmentA = await holdAndConfirm("2026-09-02T09:00:00Z");
    const appointmentB = await holdAndConfirm("2026-09-02T12:00:00Z");

    const result = await requestAppointmentReschedule(owner.client, {
      appointmentId: appointmentA,
      newStartsAt: "2026-09-02T12:00:00Z", // collides with appointmentB on the same resource
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("slot_conflict");

    const admin = createAdminClient();
    const { data: appt } = await admin
      .from("appointments")
      .select("status, starts_at")
      .eq("id", appointmentA)
      .single();
    expect(appt?.status).toBe("confirmed");
    expect(new Date(appt!.starts_at).toISOString()).toBe("2026-09-02T09:00:00.000Z");
    void appointmentB;
  });

  it("rejects rescheduling a non-confirmed (still held) appointment as not_confirmed", async () => {
    const hold = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-09-03T09:00:00Z",
    });
    expect(hold.ok).toBe(true);
    if (!hold.ok) return;

    const result = await requestAppointmentReschedule(owner.client, {
      appointmentId: hold.value.appointmentId,
      newStartsAt: "2026-09-03T14:00:00Z",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_confirmed");
  });

  it("rejects rescheduling a non-existent appointment as not_found", async () => {
    const result = await requestAppointmentReschedule(owner.client, {
      appointmentId: crypto.randomUUID(),
      newStartsAt: "2026-09-03T14:00:00Z",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_found");
  });

  it("cancels a confirmed appointment, recording both audit events with a reason, and a cancellation notification_jobs row", async () => {
    const appointmentId = await holdAndConfirm("2026-09-04T09:00:00Z");

    const result: BookingResult<{ appointmentId: string; status: string }> = await cancelAppointment(owner.client, {
      appointmentId,
      reason: "Customer request",
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe("cancelled");

    const admin = createAdminClient();
    const { data: events } = await admin
      .from("appointment_events")
      .select("event_type, reason")
      .eq("appointment_id", appointmentId)
      .order("created_at");
    expect(events?.map((e) => e.event_type)).toEqual(
      expect.arrayContaining(["appointment.cancellation_requested", "appointment.cancelled"]),
    );
    // Only the two cancellation-related events carry a reason -- the
    // earlier held/confirmed events (from holdAndConfirm's setup) correctly
    // have reason=null, so the check is scoped to the cancellation pair.
    const cancellationEvents = events?.filter((e) => e.event_type.startsWith("appointment.cancel"));
    expect(cancellationEvents?.every((e) => e.reason === "Customer request")).toBe(true);

    const { data: notifications } = await admin
      .from("notification_jobs")
      .select("notification_type")
      .eq("appointment_id", appointmentId)
      .eq("notification_type", "cancellation");
    expect(notifications).toHaveLength(1);
  });

  it("rejects cancelling a non-confirmed (still held) appointment as not_confirmed", async () => {
    const hold = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-09-05T09:00:00Z",
    });
    expect(hold.ok).toBe(true);
    if (!hold.ok) return;

    const result = await cancelAppointment(owner.client, { appointmentId: hold.value.appointmentId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_confirmed");
  });

  it("rejects cancelling a non-existent appointment as not_found", async () => {
    const result = await cancelAppointment(owner.client, { appointmentId: crypto.randomUUID() });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_found");
  });
});
