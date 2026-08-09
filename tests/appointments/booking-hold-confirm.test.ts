import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { holdAppointmentSlot, confirmAppointmentHold } from "@/lib/appointments/booking";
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

// Requires a real Supabase project. Two shared users/one business for the
// whole file (rate-limit discipline, same as tests/appointments/rls.test.ts)
// -- a second authenticated user is required for the genuine-parallel-hold
// test: the RPC's internal is_business_member(auth.uid()) check means the
// second racing call must come from a real signed-in member, not the
// service-role admin client (which has no auth.uid() at all and would fail
// with "not_permitted", not race at all).
describe("hold_appointment_slot / confirm_appointment_hold", () => {
  let owner: TestUser;
  let memberB: TestUser;
  let business: TestBusiness;
  let locationId: string;
  let serviceId: string;
  let resourceId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-hold-confirm");
    memberB = await createTestUser("member-b-hold-confirm");
    business = await createTestBusiness("Hold Confirm Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    await createMembership(business.id, memberB.id, "member", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    locationId = setup.location.id;
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
    await cleanupTestUser(memberB.id);
  });

  it("holds a slot successfully", async () => {
    const result = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-08-20T09:00:00Z",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.appointmentId).toBeDefined();
      expect(result.value.heldUntil).toBeDefined();
    }
    expect(result.correlationId).toBeDefined();
  });

  it("rejects an unknown service as invalid_request", async () => {
    const result = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId: crypto.randomUUID(),
      resourceId,
      startsAt: "2026-08-20T10:00:00Z",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_request");
  });

  it("rejects a resource that does not offer the service as invalid_request", async () => {
    const admin = createAdminClient();
    const { data: otherResource } = await admin
      .from("resources")
      .insert({ business_id: business.id, location_id: locationId, name: "Unlinked", resource_type: "person" })
      .select("id")
      .single();

    const result = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId: otherResource!.id,
      startsAt: "2026-08-20T11:00:00Z",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_request");
  });

  it("genuinely parallel hold requests (two independent authenticated sessions) on the same resource/time: exactly one succeeds, the other returns slot_conflict (never a thrown error)", async () => {
    const starts = "2026-08-21T09:00:00Z";
    const [resultOne, resultTwo] = await Promise.all([
      holdAppointmentSlot(owner.client, { businessId: business.id, serviceId, resourceId, startsAt: starts }),
      holdAppointmentSlot(memberB.client, { businessId: business.id, serviceId, resourceId, startsAt: starts }),
    ]);

    const outcomes = [resultOne, resultTwo];
    const succeeded = outcomes.filter((o) => o.ok);
    const conflicted = outcomes.filter((o) => !o.ok && o.reason === "slot_conflict");

    expect(succeeded).toHaveLength(1);
    expect(conflicted).toHaveLength(1);
  });

  it("confirms a fresh hold, writes appointment_events, audit_events, and a pending confirmation notification_jobs row", async () => {
    const holdResult = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-08-22T09:00:00Z",
    });
    expect(holdResult.ok).toBe(true);
    if (!holdResult.ok) return;

    const contact = await createTestContact(business.id, { name: "Sarah Miller" });
    const contactId = contact.id;
    const confirmResult = await confirmAppointmentHold(owner.client, {
      appointmentId: holdResult.value.appointmentId,
      contactId,
      correlationId: holdResult.correlationId, // deliberately link the two calls
    });

    expect(confirmResult.ok).toBe(true);
    if (confirmResult.ok) {
      expect(confirmResult.value.status).toBe("confirmed");
    }
    expect(confirmResult.correlationId).toBe(holdResult.correlationId);

    const admin = createAdminClient();
    const { data: events } = await admin
      .from("appointment_events")
      .select("event_type, correlation_id")
      .eq("appointment_id", holdResult.value.appointmentId)
      .order("created_at");
    expect(events?.map((e) => e.event_type)).toEqual(["appointment.held", "appointment.confirmed"]);
    expect(events?.every((e) => e.correlation_id === holdResult.correlationId)).toBe(true);

    const { data: auditRows } = await admin
      .from("audit_events")
      .select("event_type, metadata")
      .eq("business_id", business.id)
      .eq("event_type", "appointment.confirmed");
    const matching = auditRows?.find(
      (r) => (r.metadata as Record<string, unknown>)?.appointment_id === holdResult.value.appointmentId,
    );
    expect(matching).toBeDefined();
    expect((matching?.metadata as Record<string, unknown>)?.correlation_id).toBe(holdResult.correlationId);

    const { data: notifications } = await admin
      .from("notification_jobs")
      .select("notification_type, status, recipient_contact_id, correlation_id")
      .eq("appointment_id", holdResult.value.appointmentId);
    expect(notifications).toHaveLength(1);
    expect(notifications?.[0]).toMatchObject({
      notification_type: "confirmation",
      status: "pending",
      recipient_contact_id: contactId,
      correlation_id: holdResult.correlationId,
    });
  });

  it("rejects confirming an already-expired hold as not_an_active_hold", async () => {
    const holdResult = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-08-23T09:00:00Z",
      holdMinutes: 0, // expires essentially immediately relative to `now()` inside the RPC
    });
    expect(holdResult.ok).toBe(true);
    if (!holdResult.ok) return;

    // Force the hold to be unambiguously in the past, independent of timing.
    const admin = createAdminClient();
    await admin
      .from("appointments")
      .update({ held_until: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", holdResult.value.appointmentId);

    const confirmResult = await confirmAppointmentHold(owner.client, {
      appointmentId: holdResult.value.appointmentId,
      contactId: crypto.randomUUID(),
    });
    expect(confirmResult.ok).toBe(false);
    if (!confirmResult.ok) expect(confirmResult.reason).toBe("not_an_active_hold");
  });

  it("rejects confirming a non-existent appointment as not_found", async () => {
    const result = await confirmAppointmentHold(owner.client, {
      appointmentId: crypto.randomUUID(),
      contactId: crypto.randomUUID(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_found");
  });
});
