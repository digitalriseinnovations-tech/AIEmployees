import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  publicHoldAppointmentSlot,
  publicConfirmAppointmentHold,
  publicRequestAppointmentReschedule,
  publicCancelAppointment,
  fetchPublicAppointmentByToken,
} from "@/lib/appointments/public-booking";
import { computeAvailableSlots } from "@/lib/appointments/availability";
import {
  createTestBusiness,
  createBookableAppointmentDomainSetup,
  cleanupTestBusiness,
  type TestBusiness,
} from "../setup/fixtures";

// Every startsAt in this file is computed relative to "now" (never a
// hardcoded date) and kept well inside the 60-day booking horizon
// (lib/appointments/availability.ts's DEFAULT_BOOKING_HORIZON_DAYS) --
// publicHoldAppointmentSlot now re-validates every requested time against
// real, currently-open availability (T-009.1 / T-010), so a hardcoded
// future date that was safely "in the future" when this file was written
// eventually drifts past the horizon as real time passes and starts
// failing for a reason that has nothing to do with what each test is
// actually checking.
function daysFromNow(days: number, hour = 9, minute = 0): string {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

// The new public_* RPCs have EXECUTE revoked from anon AND authenticated --
// they are only ever reachable via the service-role admin client, called
// from server-only Next.js code (lib/appointments/actions/public-booking.ts).
// These tests exercise them exactly the way production does: through the
// admin client, never a signed-in user client.
describe("public booking RPCs", () => {
  const admin = createAdminClient();
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let resourceId2: string;
  let locationId: string;

  beforeAll(async () => {
    business = await createTestBusiness("Public Booking Clinic");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
    locationId = setup.location.id;

    // A second bookable resource for the same service, so "any available"
    // has a genuine choice to make.
    const { data: resource2 } = await admin
      .from("resources")
      .insert({ business_id: business.id, location_id: setup.location.id, name: "Second Practitioner", resource_type: "person" })
      .select("id")
      .single();
    resourceId2 = resource2!.id;
    await admin.from("resource_services").insert({ business_id: business.id, resource_id: resourceId2, service_id: serviceId });
    for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek++) {
      await admin.from("availability_rules").insert({ business_id: business.id, resource_id: resourceId2, day_of_week: dayOfWeek, start_time: "00:00", end_time: "23:59" });
    }
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
  });

  it("successful booking: hold then confirm produces a real confirmed appointment with a real contact", async () => {
    const holdResult = await publicHoldAppointmentSlot(admin, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: daysFromNow(3),
      patientType: "new_patient",
    });
    expect(holdResult.ok).toBe(true);
    if (!holdResult.ok) return;
    expect(holdResult.value.accessToken).toBeTruthy();

    const confirmResult = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      contactName: "Taylor Reed",
      contactEmail: "taylor.reed@example.test",
      contactPhone: "555-0199",
      notes: "First visit, referred by a friend",
    });
    expect(confirmResult.ok).toBe(true);
    if (!confirmResult.ok) return;
    expect(confirmResult.value.status).toBe("confirmed");

    const { data: appointment } = await admin
      .from("appointments")
      .select("status, patient_type, notes, contact_id, source_channel")
      .eq("id", holdResult.value.appointmentId)
      .single();
    expect(appointment?.status).toBe("confirmed");
    expect(appointment?.patient_type).toBe("new_patient");
    expect(appointment?.notes).toBe("First visit, referred by a friend");
    expect(appointment?.source_channel).toBe("website");

    const { data: contact } = await admin.from("contacts").select("name, email, phone").eq("id", confirmResult.value.contactId).single();
    expect(contact).toMatchObject({ name: "Taylor Reed", email: "taylor.reed@example.test", phone: "555-0199" });

    const { data: notifications } = await admin
      .from("notification_jobs")
      .select("notification_type, status, recipient_contact_id")
      .eq("appointment_id", holdResult.value.appointmentId);
    expect(notifications).toHaveLength(1);
    expect(notifications?.[0]).toMatchObject({ notification_type: "confirmation", status: "pending", recipient_contact_id: confirmResult.value.contactId });

    const { data: events } = await admin
      .from("appointment_events")
      .select("event_type, actor_type")
      .eq("appointment_id", holdResult.value.appointmentId)
      .order("created_at");
    expect(events?.map((e) => e.event_type)).toEqual(["appointment.held", "appointment.confirmed"]);
    expect(events?.every((e) => e.actor_type === "visitor")).toBe(true);
  });

  it("unavailable slot: two concurrent holds on the same resource/time -- exactly one succeeds, the other is a slot_conflict, never a thrown error", async () => {
    const starts = daysFromNow(4);
    const [a, b] = await Promise.all([
      publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt: starts }),
      publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt: starts }),
    ]);
    const outcomes = [a, b];
    expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
    expect(outcomes.filter((o) => !o.ok && o.reason === "slot_conflict")).toHaveLength(1);
  });

  it("invalid clinic: an inactive business is rejected as clinic_not_found", async () => {
    const suspended = await createTestBusiness("Suspended Public Clinic");
    await admin.from("businesses").update({ status: "suspended" }).eq("id", suspended.id);
    const setup = await createBookableAppointmentDomainSetup(suspended.id);

    const result = await publicHoldAppointmentSlot(admin, {
      businessId: suspended.id,
      serviceId: setup.service.id,
      resourceId: setup.resource.id,
      startsAt: daysFromNow(5),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("clinic_not_found");

    await cleanupTestBusiness(suspended.id);
  });

  it("invalid clinic: an unknown business id is rejected as clinic_not_found", async () => {
    const result = await publicHoldAppointmentSlot(admin, {
      businessId: crypto.randomUUID(),
      serviceId,
      resourceId,
      startsAt: daysFromNow(5, 10),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("clinic_not_found");
  });

  it("cancelled slot: cancelling a confirmed booking frees the slot for a new booking at the exact same time", async () => {
    const starts = daysFromNow(6);
    const firstHold = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt: starts });
    if (!firstHold.ok) throw new Error("setup failed");
    const firstConfirm = await publicConfirmAppointmentHold(admin, {
      appointmentId: firstHold.value.appointmentId,
      accessToken: firstHold.value.accessToken,
      contactName: "First Patient",
      contactEmail: "first-patient@example.test",
    });
    expect(firstConfirm.ok).toBe(true);

    // Before cancelling, the same slot is genuinely unavailable.
    const conflictHold = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt: starts });
    expect(conflictHold.ok).toBe(false);
    if (!conflictHold.ok) expect(conflictHold.reason).toBe("slot_conflict");

    const cancelResult = await publicCancelAppointment(admin, {
      appointmentId: firstHold.value.appointmentId,
      accessToken: firstHold.value.accessToken,
    });
    expect(cancelResult.ok).toBe(true);
    if (cancelResult.ok) expect(cancelResult.value.status).toBe("cancelled");

    const secondHold = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt: starts });
    expect(secondHold.ok).toBe(true);
  });

  it("any available practitioner: computeAvailableSlots (the existing engine, unmodified) resolves a bookable resource deterministically", async () => {
    const dateFrom = new Date(daysFromNow(7, 0, 0));
    const dateTo = new Date(dateFrom.getTime() + 86_400_000);
    const slots = await computeAvailableSlots(admin, { businessId: business.id, serviceId, dateFrom, dateTo });
    expect(slots.length).toBeGreaterThan(0);
    const chosen = slots[0];
    expect([resourceId, resourceId2]).toContain(chosen.resourceId);

    const holdResult = await publicHoldAppointmentSlot(admin, {
      businessId: business.id,
      serviceId,
      resourceId: chosen.resourceId,
      startsAt: chosen.startsAt,
    });
    expect(holdResult.ok).toBe(true);
  });

  it("specific practitioner: holding against a resource that does not offer the service is rejected", async () => {
    const { data: unlinkedResource } = await admin
      .from("resources")
      .insert({ business_id: business.id, location_id: locationId, name: "Unlinked", resource_type: "person" })
      .select("id")
      .single();

    const result = await publicHoldAppointmentSlot(admin, {
      businessId: business.id,
      serviceId,
      resourceId: unlinkedResource!.id,
      startsAt: daysFromNow(8),
    });
    expect(result.ok).toBe(false);
    // The availability re-validation pre-check (T-009.1/T-010) runs before
    // the RPC's own "resource does not offer this service" check -- an
    // unlinked resource trivially has zero genuine availability for this
    // service, so it's caught as slot_conflict rather than the RPC's more
    // specific invalid_request. Safety is identical either way; see the
    // comment on publicHoldAppointmentSlot.
    if (!result.ok) expect(result.reason).toBe("slot_conflict");
  });

  it("new patient vs existing patient: patient_type is stored, and an existing contact (matched by email) is reused rather than duplicated", async () => {
    const email = `returning-${crypto.randomUUID()}@example.test`;
    const starts1 = daysFromNow(9);
    const starts2 = daysFromNow(9, 10);

    const firstHold = await publicHoldAppointmentSlot(admin, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: starts1,
      patientType: "new_patient",
    });
    if (!firstHold.ok) throw new Error("setup failed");
    const firstConfirm = await publicConfirmAppointmentHold(admin, {
      appointmentId: firstHold.value.appointmentId,
      accessToken: firstHold.value.accessToken,
      contactName: "Returning Patient",
      contactEmail: email,
    });
    expect(firstConfirm.ok).toBe(true);
    if (!firstConfirm.ok) return;

    const secondHold = await publicHoldAppointmentSlot(admin, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: starts2,
      patientType: "existing_patient",
    });
    if (!secondHold.ok) throw new Error("setup failed");
    const secondConfirm = await publicConfirmAppointmentHold(admin, {
      appointmentId: secondHold.value.appointmentId,
      accessToken: secondHold.value.accessToken,
      contactName: "Returning Patient",
      contactEmail: email,
    });
    expect(secondConfirm.ok).toBe(true);
    if (!secondConfirm.ok) return;

    expect(secondConfirm.value.contactId).toBe(firstConfirm.value.contactId);

    const { data: secondAppt } = await admin.from("appointments").select("patient_type").eq("id", secondHold.value.appointmentId).single();
    expect(secondAppt?.patient_type).toBe("existing_patient");
  });

  it("tenant isolation: a resource/service from a different business can never be booked against this business_id", async () => {
    const otherBusiness = await createTestBusiness("Other Public Clinic");
    const otherSetup = await createBookableAppointmentDomainSetup(otherBusiness.id);

    const crossTenantHold = await publicHoldAppointmentSlot(admin, {
      businessId: business.id, // this business...
      serviceId: otherSetup.service.id, // ...but the OTHER business's service
      resourceId: otherSetup.resource.id,
      startsAt: daysFromNow(10),
    });
    expect(crossTenantHold.ok).toBe(false);
    // See the "specific practitioner" test above -- the availability
    // pre-check catches this cross-tenant mismatch first, as slot_conflict.
    if (!crossTenantHold.ok) expect(crossTenantHold.reason).toBe("slot_conflict");

    await cleanupTestBusiness(otherBusiness.id);
  });

  it("duplicate booking attempts: confirming the same hold a second time fails cleanly instead of double-confirming", async () => {
    const holdResult = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt: daysFromNow(11) });
    if (!holdResult.ok) throw new Error("setup failed");

    const first = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      contactName: "Dup Patient",
      contactEmail: "dup-patient@example.test",
    });
    expect(first.ok).toBe(true);

    const second = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      contactName: "Dup Patient",
      contactEmail: "dup-patient@example.test",
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("not_an_active_hold");

    const { data: notifications } = await admin.from("notification_jobs").select("id").eq("appointment_id", holdResult.value.appointmentId);
    expect(notifications).toHaveLength(1); // no duplicate notification from the rejected second confirm
  });

  it("access-token authorization: confirming with the wrong token is rejected", async () => {
    const holdResult = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt: daysFromNow(12) });
    if (!holdResult.ok) throw new Error("setup failed");

    const result = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: "wrong-token",
      contactName: "Someone",
      contactEmail: "someone@example.test",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_token");
  });

  it("reschedule via token: moves a confirmed appointment; the wrong token is rejected", async () => {
    const originalStart = daysFromNow(13);
    const newStart = daysFromNow(13, 14);
    const holdResult = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt: originalStart });
    if (!holdResult.ok) throw new Error("setup failed");
    const confirmResult = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      contactName: "Resched Patient",
      contactEmail: "resched-patient@example.test",
    });
    if (!confirmResult.ok) throw new Error("setup failed");

    const wrongToken = await publicRequestAppointmentReschedule(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: "wrong-token",
      newStartsAt: newStart,
    });
    expect(wrongToken.ok).toBe(false);
    if (!wrongToken.ok) expect(wrongToken.reason).toBe("invalid_token");

    const rescheduleResult = await publicRequestAppointmentReschedule(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      newStartsAt: newStart,
    });
    expect(rescheduleResult.ok).toBe(true);
    if (rescheduleResult.ok) expect(new Date(rescheduleResult.value.startsAt).toISOString()).toBe(newStart);

    const { data: appointment } = await admin.from("appointments").select("status, starts_at").eq("id", holdResult.value.appointmentId).single();
    expect(appointment?.status).toBe("confirmed");
    expect(new Date(appointment!.starts_at).toISOString()).toBe(newStart);
  });

  it("cancel via token: the wrong token is rejected, the correct token cancels", async () => {
    const holdResult = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt: daysFromNow(14) });
    if (!holdResult.ok) throw new Error("setup failed");
    const confirmResult = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      contactName: "Cancel Patient",
      contactEmail: "cancel-patient@example.test",
    });
    if (!confirmResult.ok) throw new Error("setup failed");

    const wrongToken = await publicCancelAppointment(admin, { appointmentId: holdResult.value.appointmentId, accessToken: "wrong-token" });
    expect(wrongToken.ok).toBe(false);
    if (!wrongToken.ok) expect(wrongToken.reason).toBe("invalid_token");

    const result = await publicCancelAppointment(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      reason: "Change of plans",
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe("cancelled");
  });

  it("fetchPublicAppointmentByToken: returns null for a wrong token or a missing appointment, never distinguishing the two", async () => {
    const holdResult = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt: daysFromNow(15) });
    if (!holdResult.ok) throw new Error("setup failed");

    const wrongToken = await fetchPublicAppointmentByToken(admin, holdResult.value.appointmentId, "wrong-token");
    expect(wrongToken).toBeNull();

    const missingAppointment = await fetchPublicAppointmentByToken(admin, crypto.randomUUID(), "wrong-token");
    expect(missingAppointment).toBeNull();

    const correct = await fetchPublicAppointmentByToken(admin, holdResult.value.appointmentId, holdResult.value.accessToken);
    expect(correct?.appointmentId).toBe(holdResult.value.appointmentId);
    expect(correct?.status).toBe("held");
  });
});
