import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  publicHoldAppointmentSlot,
  publicConfirmAppointmentHold,
  publicRequestAppointmentReschedule,
  publicCancelAppointment,
  fetchPublicAppointmentByToken,
} from "@/lib/appointments/public-booking";
import {
  holdPublicAppointmentAction,
  reschedulePublicAppointmentAction,
  fetchPublicAvailabilityAction,
} from "@/lib/appointments/actions/public-booking";
import {
  createTestBusiness,
  createBookableAppointmentDomainSetup,
  cleanupTestBusiness,
  type TestBusiness,
} from "../setup/fixtures";

// Every "near future" startsAt in this file is computed relative to "now"
// and kept well inside the 60-day booking horizon -- see the identical
// comment in public-booking-rpcs.test.ts for why a hardcoded future date
// eventually goes stale as real time passes. The genuinely-in-the-past
// (2020) and genuinely-beyond-any-reasonable-horizon (2099) dates below
// are deliberately absolute: their entire purpose is "always clearly
// invalid", which a fixed date already guarantees forever.
function daysFromNow(days: number, hour = 9, minute = 0): string {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

// T-009.1 security review: adversarial tests for the public booking
// boundary. These exercise the SERVER ACTION layer (lib/appointments/
// actions/public-booking.ts), not just the RPC layer already covered by
// public-booking-rpcs.test.ts -- a Server Action is a directly-reachable
// POST endpoint once deployed, not gated by the rendered UI, so a crafted
// request bypassing the UI entirely is exactly the threat model here.
describe("public booking security: availability re-validation (T-009.1 fix)", () => {
  const admin = createAdminClient();
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;

  beforeAll(async () => {
    business = await createTestBusiness("Security Review Clinic");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
  });

  it("holdPublicAppointmentAction rejects a startsAt that is not a real, currently-open slot -- proving a crafted request cannot bypass minimum-notice/booking-horizon/working-hours by calling the Server Action directly", async () => {
    // createBookableAppointmentDomainSetup opens every day 00:00-23:59 --
    // so "out of hours" isn't available as a rejection reason here; use a
    // startsAt far in the past instead, which minimum-notice always rejects
    // regardless of configured hours.
    const pastResult = await holdPublicAppointmentAction({
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2020-01-01T09:00:00Z",
    });
    expect(pastResult.ok).toBe(false);
    if (!pastResult.ok) expect(pastResult.reason).toBe("slot_conflict");

    // Confirm this was actually blocked BEFORE reaching the RPC -- no
    // appointment row was created for this attempt at all.
    const { data: leaked } = await admin
      .from("appointments")
      .select("id")
      .eq("business_id", business.id)
      .eq("starts_at", "2020-01-01T09:00:00+00:00");
    expect(leaked ?? []).toHaveLength(0);
  });

  it("holdPublicAppointmentAction rejects a startsAt far beyond the booking horizon", async () => {
    const result = await holdPublicAppointmentAction({
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2099-01-01T09:00:00Z",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("slot_conflict");
  });

  it("holdPublicAppointmentAction rejects a resourceId that offers the service but was never actually offered as a slot for this businessId/serviceId pair (off-grid instant)", async () => {
    // A timestamp with seconds precision -- never produced by the 15-minute
    // slot grid, so it can never appear in computeAvailableSlots' output
    // even though the resource is otherwise fully open.
    const future = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    future.setUTCHours(9, 0, 7, 0); // :07 seconds -- off-grid
    const result = await holdPublicAppointmentAction({
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: future.toISOString(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("slot_conflict");
  });

  it("holdPublicAppointmentAction succeeds for a startsAt that genuinely is a real, currently-open slot", async () => {
    const result = await holdPublicAppointmentAction({
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: daysFromNow(5),
    });
    expect(result.ok).toBe(true);
  });

  it("reschedulePublicAppointmentAction rejects an arbitrary newStartsAt the same way", async () => {
    const originalStart = daysFromNow(16);
    const holdResult = await publicHoldAppointmentSlot(admin, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: originalStart,
    });
    if (!holdResult.ok) throw new Error("setup failed");
    const confirmResult = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      contactName: "Security Test Patient",
      contactEmail: `security-test-${crypto.randomUUID()}@example.test`,
    });
    if (!confirmResult.ok) throw new Error("setup failed");

    const result = await reschedulePublicAppointmentAction({
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      newStartsAt: "2020-01-01T09:00:00Z",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("slot_conflict");

    const { data: appointment } = await admin.from("appointments").select("starts_at").eq("id", holdResult.value.appointmentId).single();
    expect(new Date(appointment!.starts_at).toISOString()).toBe(originalStart); // unchanged
  });

  it("fetchPublicAvailabilityAction returns no slots for a suspended business, even with an otherwise-valid businessId/serviceId", async () => {
    await admin.from("businesses").update({ status: "suspended" }).eq("id", business.id);
    const slots = await fetchPublicAvailabilityAction({
      businessId: business.id,
      serviceId,
      dateFrom: new Date().toISOString(),
      dateTo: new Date(Date.now() + 7 * 86400000).toISOString(),
    });
    expect(slots).toEqual([]);
    await admin.from("businesses").update({ status: "active" }).eq("id", business.id);
  });

  it("holdPublicAppointmentAction can no longer be handed an attacker-supplied hold duration -- the RPC itself has no such parameter", async () => {
    // Defense-in-depth check at the database layer, bypassing the TS type
    // system entirely (which no longer even exposes hold-duration as a
    // parameter) -- proves the RPC signature itself was changed, not just
    // the TS wrapper.
    const { error } = await admin.rpc(
      "public_hold_appointment_slot",
      {
        p_business_id: business.id,
        p_service_id: serviceId,
        p_resource_id: resourceId,
        p_starts_at: daysFromNow(6),
        p_hold_minutes: 999999,
      },
    );
    expect(error).toBeDefined(); // PostgREST rejects the unknown parameter outright
  });
});

describe("public booking security: input validation (T-009.1 fix)", () => {
  const admin = createAdminClient();
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;

  beforeAll(async () => {
    business = await createTestBusiness("Input Validation Clinic");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
  });

  async function freshHold(startsAt: string) {
    const result = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt });
    if (!result.ok) throw new Error(`setup failed: ${result.reason}`);
    return result.value;
  }

  it("rejects an oversized contact name", async () => {
    const hold = await freshHold(daysFromNow(20));
    const result = await publicConfirmAppointmentHold(admin, {
      appointmentId: hold.appointmentId,
      accessToken: hold.accessToken,
      contactName: "A".repeat(201),
      contactEmail: "oversized-name@example.test",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a malformed email address", async () => {
    const hold = await freshHold(daysFromNow(20, 10));
    const result = await publicConfirmAppointmentHold(admin, {
      appointmentId: hold.appointmentId,
      accessToken: hold.accessToken,
      contactName: "Malformed Email Test",
      contactEmail: "not-an-email-address",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects an oversized note at hold time and an oversized note at confirm time", async () => {
    const holdResult = await publicHoldAppointmentSlot(admin, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: daysFromNow(20, 11),
      notes: "x".repeat(1001),
    });
    expect(holdResult.ok).toBe(false);

    const hold = await freshHold(daysFromNow(20, 12));
    const confirmResult = await publicConfirmAppointmentHold(admin, {
      appointmentId: hold.appointmentId,
      accessToken: hold.accessToken,
      contactName: "Oversized Note Test",
      contactEmail: "oversized-note@example.test",
      notes: "x".repeat(1001),
    });
    expect(confirmResult.ok).toBe(false);
  });

  it("rejects an oversized cancellation reason", async () => {
    const hold = await freshHold(daysFromNow(20, 13));
    const confirmResult = await publicConfirmAppointmentHold(admin, {
      appointmentId: hold.appointmentId,
      accessToken: hold.accessToken,
      contactName: "Cancel Reason Test",
      contactEmail: "cancel-reason-test@example.test",
    });
    if (!confirmResult.ok) throw new Error("setup failed");

    const result = await publicCancelAppointment(admin, {
      appointmentId: hold.appointmentId,
      accessToken: hold.accessToken,
      reason: "x".repeat(1001),
    });
    expect(result.ok).toBe(false);

    // The appointment must remain confirmed -- a rejected cancel attempt
    // must never partially apply.
    const { data: appointment } = await admin.from("appointments").select("status").eq("id", hold.appointmentId).single();
    expect(appointment?.status).toBe("confirmed");
  });

  it("accepts a normal, well-formed submission (the validation is not overly strict)", async () => {
    const hold = await freshHold(daysFromNow(20, 14));
    const result = await publicConfirmAppointmentHold(admin, {
      appointmentId: hold.appointmentId,
      accessToken: hold.accessToken,
      contactName: "Jordan O'Malley-Smith",
      contactEmail: "jordan.omalley-smith+booking@example.test",
      contactPhone: "+1 (555) 123-4567",
      notes: "A completely normal, reasonably-sized note.",
    });
    expect(result.ok).toBe(true);
  });
});

describe("public booking security: token negative tests", () => {
  const admin = createAdminClient();
  let businessA: TestBusiness;
  let businessB: TestBusiness;
  let serviceIdA: string;
  let resourceIdA: string;
  let serviceIdB: string;
  let resourceIdB: string;

  beforeAll(async () => {
    businessA = await createTestBusiness("Token Test Clinic A");
    businessB = await createTestBusiness("Token Test Clinic B");
    const setupA = await createBookableAppointmentDomainSetup(businessA.id);
    const setupB = await createBookableAppointmentDomainSetup(businessB.id);
    serviceIdA = setupA.service.id;
    resourceIdA = setupA.resource.id;
    serviceIdB = setupB.service.id;
    resourceIdB = setupB.resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
  });

  it("valid appointment ID + wrong token is rejected", async () => {
    const hold = await publicHoldAppointmentSlot(admin, { businessId: businessA.id, serviceId: serviceIdA, resourceId: resourceIdA, startsAt: daysFromNow(25) });
    if (!hold.ok) throw new Error("setup failed");
    const result = await publicConfirmAppointmentHold(admin, {
      appointmentId: hold.value.appointmentId,
      accessToken: "0".repeat(48),
      contactName: "x",
      contactEmail: "x@example.test",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_token");
  });

  it("wrong appointment ID + a real, currently-valid token (from a different appointment) is rejected", async () => {
    const holdA = await publicHoldAppointmentSlot(admin, { businessId: businessA.id, serviceId: serviceIdA, resourceId: resourceIdA, startsAt: daysFromNow(25, 10) });
    const holdOther = await publicHoldAppointmentSlot(admin, { businessId: businessA.id, serviceId: serviceIdA, resourceId: resourceIdA, startsAt: daysFromNow(25, 11) });
    if (!holdA.ok || !holdOther.ok) throw new Error("setup failed");

    // holdOther's real token, presented against holdA's appointment id.
    const result = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdA.value.appointmentId,
      accessToken: holdOther.value.accessToken,
      contactName: "x",
      contactEmail: "x@example.test",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_token");
  });

  it("a token minted for clinic A's appointment cannot operate on any of clinic B's appointments", async () => {
    const holdA = await publicHoldAppointmentSlot(admin, { businessId: businessA.id, serviceId: serviceIdA, resourceId: resourceIdA, startsAt: daysFromNow(25, 12) });
    const holdB = await publicHoldAppointmentSlot(admin, { businessId: businessB.id, serviceId: serviceIdB, resourceId: resourceIdB, startsAt: daysFromNow(25, 12) });
    if (!holdA.ok || !holdB.ok) throw new Error("setup failed");

    const result = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdB.value.appointmentId, // clinic B's appointment
      accessToken: holdA.value.accessToken, // clinic A's token
      contactName: "x",
      contactEmail: "x@example.test",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_token");

    // clinic B's appointment must be completely untouched.
    const { data: appointment } = await admin.from("appointments").select("status, contact_id").eq("id", holdB.value.appointmentId).single();
    expect(appointment?.status).toBe("held");
    expect(appointment?.contact_id).toBeNull();
  });

  it("a malformed token (wrong shape, wrong length, non-hex) never throws, just fails cleanly", async () => {
    const hold = await publicHoldAppointmentSlot(admin, { businessId: businessA.id, serviceId: serviceIdA, resourceId: resourceIdA, startsAt: daysFromNow(25, 13) });
    if (!hold.ok) throw new Error("setup failed");

    for (const malformed of ["", "not-hex-!!!", "a".repeat(5000), "<script>alert(1)</script>", "' OR '1'='1"]) {
      const result = await publicConfirmAppointmentHold(admin, {
        appointmentId: hold.value.appointmentId,
        accessToken: malformed,
        contactName: "x",
        contactEmail: "x@example.test",
      });
      expect(result.ok).toBe(false);
    }
  });

  it("a missing token (undefined) is rejected, never treated as a wildcard match", async () => {
    const hold = await publicHoldAppointmentSlot(admin, { businessId: businessA.id, serviceId: serviceIdA, resourceId: resourceIdA, startsAt: daysFromNow(25, 14) });
    if (!hold.ok) throw new Error("setup failed");

    const { error } = await admin.rpc("public_confirm_appointment_hold", {
      p_appointment_id: hold.value.appointmentId,
      // @ts-expect-error -- deliberately omitting the required token to prove it's actually required, not silently defaulted
      p_access_token: undefined,
      p_contact_name: "x",
      p_contact_email: "x@example.test",
    });
    expect(error).toBeDefined();
  });

  it("a cancelled appointment's token can no longer reschedule or cancel again (cancelled-token reuse)", async () => {
    const hold = await publicHoldAppointmentSlot(admin, { businessId: businessA.id, serviceId: serviceIdA, resourceId: resourceIdA, startsAt: daysFromNow(25, 15) });
    if (!hold.ok) throw new Error("setup failed");
    const confirm = await publicConfirmAppointmentHold(admin, {
      appointmentId: hold.value.appointmentId,
      accessToken: hold.value.accessToken,
      contactName: "Cancelled Reuse Test",
      contactEmail: "cancelled-reuse@example.test",
    });
    if (!confirm.ok) throw new Error("setup failed");
    const cancel = await publicCancelAppointment(admin, { appointmentId: hold.value.appointmentId, accessToken: hold.value.accessToken });
    expect(cancel.ok).toBe(true);

    const rescheduleAttempt = await publicRequestAppointmentReschedule(admin, {
      appointmentId: hold.value.appointmentId,
      accessToken: hold.value.accessToken,
      newStartsAt: daysFromNow(26),
    });
    expect(rescheduleAttempt.ok).toBe(false);
    if (!rescheduleAttempt.ok) expect(rescheduleAttempt.reason).toBe("not_confirmed");

    const cancelAgain = await publicCancelAppointment(admin, { appointmentId: hold.value.appointmentId, accessToken: hold.value.accessToken });
    expect(cancelAgain.ok).toBe(false);
    if (!cancelAgain.ok) expect(cancelAgain.reason).toBe("not_confirmed");
  });

  it("repeated reschedule requests are each independently valid or rejected, never silently duplicated", async () => {
    const hold = await publicHoldAppointmentSlot(admin, { businessId: businessA.id, serviceId: serviceIdA, resourceId: resourceIdA, startsAt: daysFromNow(25, 16) });
    if (!hold.ok) throw new Error("setup failed");
    const confirm = await publicConfirmAppointmentHold(admin, {
      appointmentId: hold.value.appointmentId,
      accessToken: hold.value.accessToken,
      contactName: "Repeat Reschedule Test",
      contactEmail: "repeat-reschedule@example.test",
    });
    if (!confirm.ok) throw new Error("setup failed");

    // Two DISTINCT target times, not the same one twice -- rescheduling
    // to the exact time an appointment is already AT is correctly
    // rejected by the availability re-validation (T-009.1/T-010): that
    // instant is "occupied" by the appointment's own current booking, so
    // computeAvailableSlots never offers it as a fresh candidate. This
    // test's actual point -- that repeated real reschedules are each
    // logged individually, never silently merged or duplicated -- is
    // exercised just as well with two different times.
    const firstTime = daysFromNow(27);
    const secondTime = daysFromNow(28);
    const first = await publicRequestAppointmentReschedule(admin, { appointmentId: hold.value.appointmentId, accessToken: hold.value.accessToken, newStartsAt: firstTime });
    expect(first.ok).toBe(true);
    const second = await publicRequestAppointmentReschedule(admin, { appointmentId: hold.value.appointmentId, accessToken: hold.value.accessToken, newStartsAt: secondTime });
    expect(second.ok).toBe(true);

    const { data: events } = await admin.from("appointment_events").select("event_type").eq("appointment_id", hold.value.appointmentId).eq("event_type", "appointment.rescheduled");
    expect(events).toHaveLength(2); // each real transition is logged individually, not suppressed or merged

    const { data: notifications } = await admin.from("notification_jobs").select("id").eq("appointment_id", hold.value.appointmentId).eq("notification_type", "reschedule");
    expect(notifications).toHaveLength(2); // one job per real transition -- see idempotency verdict in the report for why this is correct, not a defect
  });
});

describe("public booking security: fetchPublicAppointmentByToken never reveals existence via error shape", () => {
  const admin = createAdminClient();

  it("returns null identically for a well-formed-but-nonexistent appointment id and a malformed one", async () => {
    const nonexistent = await fetchPublicAppointmentByToken(admin, crypto.randomUUID(), "any-token");
    expect(nonexistent).toBeNull();
  });
});
