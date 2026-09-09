import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { executeTool, type ToolExecutionContext } from "@/lib/appointments/ai-conversation/tool-executor";
import { publicHoldAppointmentSlot, publicConfirmAppointmentHold } from "@/lib/appointments/public-booking";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createTestBusiness,
  createBookableAppointmentDomainSetup,
  createTestResource,
  createTestAvailabilityRule,
  cleanupTestBusiness,
  type TestBusiness,
} from "../setup/fixtures";

function daysFromNow(days: number, hour = 9, minute = 0): string {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

function baseContext(overrides: Partial<ToolExecutionContext> = {}): ToolExecutionContext {
  return {
    businessId: "",
    businessSlug: "",
    timezone: "UTC",
    now: new Date(),
    previouslyOfferedSlots: [],
    identity: null,
    resourceNameById: new Map(),
    lastServiceId: null,
    origin: "http://localhost:3000",
    ...overrides,
  };
}

describe("executeTool", () => {
  const admin = createAdminClient();
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let locationId: string;

  beforeAll(async () => {
    business = await createTestBusiness("Tool Executor Clinic");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
    locationId = setup.location.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
  });

  it("rejects an unknown tool name safely -- never throws, never executes anything", async () => {
    const outcome = await executeTool("delete_all_appointments", {}, baseContext({ businessId: business.id, businessSlug: business.slug }));
    expect(outcome.resultForModel).toMatchObject({ error: "unknown_tool" });
    expect(outcome.bookedAppointment).toBeUndefined();
  });

  it("rejects malformed arguments via schema validation", async () => {
    const outcome = await executeTool("find_availability", { serviceId: "not-a-uuid" }, baseContext({ businessId: business.id, businessSlug: business.slug }));
    expect(outcome.resultForModel).toMatchObject({ error: "invalid_arguments" });
  });

  it("discover_services and list_practitioners return real, tenant-scoped data", async () => {
    const context = baseContext({ businessId: business.id, businessSlug: business.slug });
    const services = await executeTool("discover_services", {}, context);
    expect(services.resultForModel).toMatchObject({ services: [{ id: serviceId }] });

    const practitioners = await executeTool("list_practitioners", {}, context);
    expect(practitioners.resultForModel).toMatchObject({ practitioners: [{ id: resourceId }] });
  });

  it("find_availability returns real computed slots and never invents one for a practitioner that doesn't offer the service", async () => {
    const context = baseContext({ businessId: business.id, businessSlug: business.slug, now: new Date() });
    const real = await executeTool("find_availability", { serviceId, weekOffset: 0 }, context);
    expect(real.offeredSlots).toBeDefined();
    expect(real.offeredSlots!.length).toBeGreaterThan(0);

    const invented = await executeTool(
      "find_availability",
      { serviceId, practitionerId: crypto.randomUUID() },
      context,
    );
    expect(invented.offeredSlots).toEqual([]);
  });

  it("confirm_booking rejects a slot that was never actually offered this conversation (invented availability / invented practitioner)", async () => {
    const context = baseContext({
      businessId: business.id,
      businessSlug: business.slug,
      previouslyOfferedSlots: [], // nothing offered
    });
    const outcome = await executeTool(
      "confirm_booking",
      {
        serviceId,
        practitionerId: resourceId,
        startsAt: daysFromNow(5),
        patientType: "new_patient",
        contactName: "Invented Slot Patient",
        contactEmail: `invented-${crypto.randomUUID()}@example.test`,
      },
      context,
    );
    expect(outcome.resultForModel).toMatchObject({ error: "slot_not_offered" });
    expect(outcome.bookedAppointment).toBeUndefined();
  });

  it("confirm_booking succeeds for a genuinely offered slot and produces a REAL confirmed appointment row, correctly tagged new vs existing patient", async () => {
    const startsAt = daysFromNow(6);
    const offeredSlot = { resourceId, startsAt, endsAt: new Date(new Date(startsAt).getTime() + 30 * 60_000).toISOString() };
    const context = baseContext({ businessId: business.id, businessSlug: business.slug, previouslyOfferedSlots: [offeredSlot] });

    const newPatientEmail = `new-patient-${crypto.randomUUID()}@example.test`;
    const outcome = await executeTool(
      "confirm_booking",
      { serviceId, practitionerId: resourceId, startsAt, patientType: "new_patient", contactName: "New Patient", contactEmail: newPatientEmail },
      context,
    );
    expect(outcome.bookedAppointment).toBeDefined();

    const { data: row } = await admin
      .from("appointments")
      .select("status, patient_type")
      .eq("id", outcome.bookedAppointment!.appointmentId)
      .single();
    expect(row?.status).toBe("confirmed");
    expect(row?.patient_type).toBe("new_patient");
  });

  it("confirm_booking falls back to the conversation's own remembered serviceId when the model's copy is missing or malformed, rather than rejecting a booking whose slot match already proves the right service was found", async () => {
    const startsAt = daysFromNow(6, 10, 0);
    const offeredSlot = { resourceId, startsAt, endsAt: new Date(new Date(startsAt).getTime() + 30 * 60_000).toISOString() };
    const context = baseContext({ businessId: business.id, businessSlug: business.slug, previouslyOfferedSlots: [offeredSlot], lastServiceId: serviceId });

    // No serviceId at all this time -- e.g. the model dropped it a few turns later.
    const outcome = await executeTool(
      "confirm_booking",
      { practitionerId: resourceId, startsAt, patientType: "new_patient", contactName: "Fallback Patient", contactEmail: `fallback-${crypto.randomUUID()}@example.test` },
      context,
    );
    expect(outcome.bookedAppointment).toBeDefined();

    // A malformed (not just missing) serviceId -- e.g. the model slightly mis-transcribed it.
    const startsAt2 = daysFromNow(6, 11, 0);
    const offeredSlot2 = { resourceId, startsAt: startsAt2, endsAt: new Date(new Date(startsAt2).getTime() + 30 * 60_000).toISOString() };
    const context2 = baseContext({ businessId: business.id, businessSlug: business.slug, previouslyOfferedSlots: [offeredSlot2], lastServiceId: serviceId });
    const outcome2 = await executeTool(
      "confirm_booking",
      { serviceId: "not-a-real-uuid", practitionerId: resourceId, startsAt: startsAt2, patientType: "new_patient", contactName: "Fallback Patient 2", contactEmail: `fallback2-${crypto.randomUUID()}@example.test` },
      context2,
    );
    expect(outcome2.bookedAppointment).toBeDefined();

    // No fallback available at all -- a clear, honest error, never a crash or a fabricated booking.
    const startsAt3 = daysFromNow(6, 12, 0);
    const offeredSlot3 = { resourceId, startsAt: startsAt3, endsAt: new Date(new Date(startsAt3).getTime() + 30 * 60_000).toISOString() };
    const context3 = baseContext({ businessId: business.id, businessSlug: business.slug, previouslyOfferedSlots: [offeredSlot3], lastServiceId: null });
    const outcome3 = await executeTool(
      "confirm_booking",
      { practitionerId: resourceId, startsAt: startsAt3, patientType: "new_patient", contactName: "No Fallback Patient", contactEmail: `no-fallback-${crypto.randomUUID()}@example.test` },
      context3,
    );
    expect(outcome3.bookedAppointment).toBeUndefined();
    expect(outcome3.resultForModel).toMatchObject({ error: "missing_service_context" });
  });

  it("confirm_booking fails safely (never a fabricated success) when the real RPC reports a conflict -- e.g. a slot that was offered but has since become stale", async () => {
    const startsAt = daysFromNow(7);
    const offeredSlot = { resourceId, startsAt, endsAt: new Date(new Date(startsAt).getTime() + 30 * 60_000).toISOString() };

    // Occupy the slot for real, out from under the conversation's own offered-slots cache.
    const holdResult = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt });
    if (!holdResult.ok) throw new Error(`setup failed: ${holdResult.reason}`);
    const confirmResult = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      contactName: "Someone Else",
      contactEmail: `someone-else-${crypto.randomUUID()}@example.test`,
    });
    if (!confirmResult.ok) throw new Error(`setup failed: ${confirmResult.reason}`);

    const context = baseContext({ businessId: business.id, businessSlug: business.slug, previouslyOfferedSlots: [offeredSlot] });
    const outcome = await executeTool(
      "confirm_booking",
      { serviceId, practitionerId: resourceId, startsAt, patientType: "existing_patient", contactName: "Stale Slot Patient", contactEmail: `stale-${crypto.randomUUID()}@example.test` },
      context,
    );
    expect(outcome.bookedAppointment).toBeUndefined();
    expect(outcome.resultForModel).toMatchObject({ error: "slot_conflict" });
  });

  it("lookup_booking, reschedule_booking, and cancel_booking all require a confirmed identity -- a name or claim alone is never sufficient", async () => {
    const context = baseContext({ businessId: business.id, businessSlug: business.slug, identity: null });
    for (const tool of ["lookup_booking", "reschedule_booking", "cancel_booking"] as const) {
      const outcome = await executeTool(tool, {}, context);
      expect(outcome.resultForModel).toMatchObject({ error: "no_confirmed_identity" });
      expect(outcome.cancelledAppointmentId).toBeUndefined();
      expect(outcome.rescheduledAppointment).toBeUndefined();
    }
  });

  it("reschedule_booking only ever offers slots with the appointment's OWN existing practitioner, never a different one -- rescheduleAppointment can only change the time, not the resource, so offering another practitioner's slot would let a confirmation misleadingly claim a practitioner change that never actually happens", async () => {
    const secondResource = await createTestResource(business.id, locationId, { name: "Second Practitioner" });
    await createTestAvailabilityRule(business.id, secondResource.id, { dayOfWeek: new Date().getUTCDay() });
    await admin.from("resource_services").insert({ business_id: business.id, resource_id: secondResource.id, service_id: serviceId });

    const startsAt = daysFromNow(8);
    const holdResult = await publicHoldAppointmentSlot(admin, { businessId: business.id, serviceId, resourceId, startsAt });
    if (!holdResult.ok) throw new Error(`setup failed: ${holdResult.reason}`);
    const confirmResult = await publicConfirmAppointmentHold(admin, {
      appointmentId: holdResult.value.appointmentId,
      accessToken: holdResult.value.accessToken,
      contactName: "Reschedule Practitioner Patient",
      contactEmail: `reschedule-practitioner-${crypto.randomUUID()}@example.test`,
    });
    if (!confirmResult.ok) throw new Error(`setup failed: ${confirmResult.reason}`);

    const context = baseContext({
      businessId: business.id,
      businessSlug: business.slug,
      identity: { appointmentId: holdResult.value.appointmentId, accessToken: holdResult.value.accessToken },
    });
    const outcome = await executeTool("reschedule_booking", {}, context);
    expect(outcome.offeredSlots).toBeDefined();
    expect(outcome.offeredSlots!.length).toBeGreaterThan(0);
    expect(outcome.offeredSlots!.every((s) => s.resourceId === resourceId)).toBe(true);
    expect(outcome.offeredSlots!.some((s) => s.resourceId === secondResource.id)).toBe(false);
  });

  it("request_human_help always signals escalation, never silently swallowed", async () => {
    const outcome = await executeTool("request_human_help", { reason: "patient asked about medication" }, baseContext());
    expect(outcome.requestedEscalation).toEqual({ reason: "patient asked about medication" });
  });
});
