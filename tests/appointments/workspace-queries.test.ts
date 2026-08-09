import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { holdAppointmentSlot, confirmAppointmentHold, cancelAppointment } from "@/lib/appointments/booking";
import { fetchAppointmentsInRange, fetchAppointmentDetail } from "@/lib/appointments/workspace/queries";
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

describe("workspace queries", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;
  let appointmentId: string;
  let contactId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-workspace-queries");
    business = await createTestBusiness("Workspace Queries Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;

    const contact = await createTestContact(business.id, { name: "Priya Shah", email: "priya@example.test" });
    contactId = contact.id;

    const holdResult = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-09-01T09:00:00Z",
      patientType: "new_patient",
      notes: "Prefers morning appointments",
    });
    if (!holdResult.ok) throw new Error(`Setup hold failed: ${holdResult.reason}`);
    appointmentId = holdResult.value.appointmentId;

    const confirmResult = await confirmAppointmentHold(owner.client, { appointmentId, contactId });
    if (!confirmResult.ok) throw new Error(`Setup confirm failed: ${confirmResult.reason}`);
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
  });

  it("fetchAppointmentsInRange enriches with resource/service/contact names and patient details", async () => {
    const results = await fetchAppointmentsInRange(owner.client, business.id, {
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2026-09-02T00:00:00Z"),
    });

    const match = results.find((r) => r.id === appointmentId);
    expect(match).toBeDefined();
    expect(match?.status).toBe("confirmed");
    expect(match?.patientType).toBe("new_patient");
    expect(match?.notes).toBe("Prefers morning appointments");
    expect(match?.contactName).toBe("Priya Shah");
    expect(match?.contactEmail).toBe("priya@example.test");
    expect(match?.serviceId).toBe(serviceId);
    expect(match?.resourceId).toBe(resourceId);
  });

  it("filters by resourceId and serviceId", async () => {
    const wrongResource = await fetchAppointmentsInRange(owner.client, business.id, {
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2026-09-02T00:00:00Z"),
      resourceId: crypto.randomUUID(),
    });
    expect(wrongResource.find((r) => r.id === appointmentId)).toBeUndefined();

    const rightResource = await fetchAppointmentsInRange(owner.client, business.id, {
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2026-09-02T00:00:00Z"),
      resourceId,
      serviceId,
    });
    expect(rightResource.find((r) => r.id === appointmentId)).toBeDefined();
  });

  it("filters by status", async () => {
    const onlyCancelled = await fetchAppointmentsInRange(owner.client, business.id, {
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2026-09-02T00:00:00Z"),
      statuses: ["cancelled"],
    });
    expect(onlyCancelled.find((r) => r.id === appointmentId)).toBeUndefined();

    const onlyConfirmed = await fetchAppointmentsInRange(owner.client, business.id, {
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2026-09-02T00:00:00Z"),
      statuses: ["confirmed"],
    });
    expect(onlyConfirmed.find((r) => r.id === appointmentId)).toBeDefined();
  });

  it("search matches contact name, email, and notes", async () => {
    const byName = await fetchAppointmentsInRange(owner.client, business.id, {
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2026-09-02T00:00:00Z"),
      search: "priya",
    });
    expect(byName.find((r) => r.id === appointmentId)).toBeDefined();

    const byNote = await fetchAppointmentsInRange(owner.client, business.id, {
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2026-09-02T00:00:00Z"),
      search: "morning",
    });
    expect(byNote.find((r) => r.id === appointmentId)).toBeDefined();

    const noMatch = await fetchAppointmentsInRange(owner.client, business.id, {
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2026-09-02T00:00:00Z"),
      search: "nonexistent-patient-xyz",
    });
    expect(noMatch.find((r) => r.id === appointmentId)).toBeUndefined();
  });

  it("fetchAppointmentDetail returns the full event timeline and notification jobs", async () => {
    const detail = await fetchAppointmentDetail(owner.client, business.id, appointmentId);
    expect(detail).toBeDefined();
    expect(detail?.contactName).toBe("Priya Shah");
    expect(detail?.events.map((e) => e.eventType)).toEqual(["appointment.held", "appointment.confirmed"]);
    expect(detail?.notifications.length).toBeGreaterThan(0);
    expect(detail?.notifications[0].notificationType).toBe("confirmation");
  });

  it("fetchAppointmentDetail returns null for a different business's appointment", async () => {
    const otherBusiness = await createTestBusiness("Other Workspace Clinic");
    const detail = await fetchAppointmentDetail(owner.client, otherBusiness.id, appointmentId);
    expect(detail).toBeNull();
    await cleanupTestBusiness(otherBusiness.id);
  });

  it("cancelling an appointment is reflected in a subsequent fetch", async () => {
    const holdResult = await holdAppointmentSlot(owner.client, {
      businessId: business.id,
      serviceId,
      resourceId,
      startsAt: "2026-09-03T09:00:00Z",
    });
    if (!holdResult.ok) throw new Error("setup failed");
    const confirmResult = await confirmAppointmentHold(owner.client, {
      appointmentId: holdResult.value.appointmentId,
      contactId,
    });
    if (!confirmResult.ok) throw new Error("setup failed");
    const cancelResult = await cancelAppointment(owner.client, { appointmentId: holdResult.value.appointmentId });
    expect(cancelResult.ok).toBe(true);

    const results = await fetchAppointmentsInRange(owner.client, business.id, {
      from: new Date("2026-09-03T00:00:00Z"),
      to: new Date("2026-09-04T00:00:00Z"),
    });
    expect(results.find((r) => r.id === holdResult.value.appointmentId)?.status).toBe("cancelled");
  });
});
