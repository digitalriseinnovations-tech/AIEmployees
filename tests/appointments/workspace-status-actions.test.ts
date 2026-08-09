import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  holdAppointmentSlot,
  confirmAppointmentHold,
  markAppointmentCompleted,
  markAppointmentNoShow,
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

describe("mark_appointment_completed / mark_appointment_no_show", () => {
  let owner: TestUser;
  let outsider: TestUser;
  let business: TestBusiness;
  let outsiderBusiness: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let contactId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-status-actions");
    outsider = await createTestUser("outsider-status-actions");
    business = await createTestBusiness("Status Actions Clinic");
    outsiderBusiness = await createTestBusiness("Status Actions Outsider Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    await createMembership(outsiderBusiness.id, outsider.id, "owner", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
    const contact = await createTestContact(business.id);
    contactId = contact.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestBusiness(outsiderBusiness.id);
    await cleanupTestUser(owner.id);
    await cleanupTestUser(outsider.id);
  });

  async function bookConfirmed(startsAt: string) {
    const holdResult = await holdAppointmentSlot(owner.client, { businessId: business.id, serviceId, resourceId, startsAt });
    if (!holdResult.ok) throw new Error(`Setup hold failed: ${holdResult.reason}`);
    const confirmResult = await confirmAppointmentHold(owner.client, { appointmentId: holdResult.value.appointmentId, contactId });
    if (!confirmResult.ok) throw new Error(`Setup confirm failed: ${confirmResult.reason}`);
    return holdResult.value.appointmentId;
  }

  it("marks a confirmed appointment completed and records the event + audit trail", async () => {
    const appointmentId = await bookConfirmed("2026-09-20T09:00:00Z");
    const result = await markAppointmentCompleted(owner.client, { appointmentId });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe("completed");

    const admin = createAdminClient();
    const { data: appointment } = await admin.from("appointments").select("status").eq("id", appointmentId).single();
    expect(appointment?.status).toBe("completed");

    const { data: events } = await admin
      .from("appointment_events")
      .select("event_type")
      .eq("appointment_id", appointmentId)
      .order("created_at");
    expect(events?.map((e) => e.event_type)).toEqual(["appointment.held", "appointment.confirmed", "appointment.completed"]);

    const { data: auditRows } = await admin
      .from("audit_events")
      .select("metadata")
      .eq("business_id", business.id)
      .eq("event_type", "appointment.completed");
    expect(auditRows?.some((r) => (r.metadata as Record<string, unknown>)?.appointment_id === appointmentId)).toBe(true);
  });

  it("marks a confirmed appointment as no-show and records the event", async () => {
    const appointmentId = await bookConfirmed("2026-09-20T10:00:00Z");
    const result = await markAppointmentNoShow(owner.client, { appointmentId });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe("no_show");

    const admin = createAdminClient();
    const { data: events } = await admin
      .from("appointment_events")
      .select("event_type")
      .eq("appointment_id", appointmentId)
      .eq("event_type", "appointment.no_show");
    expect(events).toHaveLength(1);
  });

  it("rejects completing an appointment that is not confirmed (e.g. already completed)", async () => {
    const appointmentId = await bookConfirmed("2026-09-20T11:00:00Z");
    const first = await markAppointmentCompleted(owner.client, { appointmentId });
    expect(first.ok).toBe(true);

    const second = await markAppointmentCompleted(owner.client, { appointmentId });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("not_confirmed");
  });

  it("rejects marking a merely-held (not yet confirmed) appointment as completed", async () => {
    const holdResult = await holdAppointmentSlot(owner.client, { businessId: business.id, serviceId, resourceId, startsAt: "2026-09-20T12:00:00Z" });
    if (!holdResult.ok) throw new Error("setup failed");
    const result = await markAppointmentCompleted(owner.client, { appointmentId: holdResult.value.appointmentId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_confirmed");
  });

  it("rejects an unknown appointment as not_found", async () => {
    const result = await markAppointmentCompleted(owner.client, { appointmentId: crypto.randomUUID() });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_found");
  });

  it("rejects a non-member of the owning business as not_permitted", async () => {
    const appointmentId = await bookConfirmed("2026-09-20T13:00:00Z");
    const result = await markAppointmentCompleted(outsider.client, { appointmentId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
  });
});

describe("hold_appointment_slot: patient_type and notes", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-patient-type");
    business = await createTestBusiness("Patient Type Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
  });

  it("stores a valid patient_type and note on the held row", async () => {
    const result = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-09-21T09:00:00Z",
      patientType: "existing_patient",
      notes: "Reschedule from last week's cancellation",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const admin = createAdminClient();
    const { data: appointment } = await admin
      .from("appointments")
      .select("patient_type, notes")
      .eq("id", result.value.appointmentId)
      .single();
    expect(appointment?.patient_type).toBe("existing_patient");
    expect(appointment?.notes).toBe("Reschedule from last week's cancellation");
  });

  it("leaves patient_type and notes null when omitted", async () => {
    const result = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-09-21T10:00:00Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const admin = createAdminClient();
    const { data: appointment } = await admin
      .from("appointments")
      .select("patient_type, notes")
      .eq("id", result.value.appointmentId)
      .single();
    expect(appointment?.patient_type).toBeNull();
    expect(appointment?.notes).toBeNull();
  });

  it("rejects an invalid patient_type value", async () => {
    const result = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-09-21T11:00:00Z",
      // @ts-expect-error -- deliberately passing an invalid value to exercise the RPC's own validation
      patientType: "vip_patient",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_request");
  });
});
