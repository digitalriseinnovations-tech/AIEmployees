import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { createManualAppointmentInternal, searchContactsInternal } from "@/lib/appointments/actions/manual-booking-internal";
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

describe("createManualAppointmentInternal", () => {
  let owner: TestUser;
  let outsider: TestUser;
  let business: TestBusiness;
  let otherBusiness: TestBusiness;
  let serviceId: string;
  let resourceId: string;

  beforeAll(async () => {
    owner = await createTestUser("owner-manual-booking");
    outsider = await createTestUser("outsider-manual-booking");
    business = await createTestBusiness("Manual Booking Clinic");
    otherBusiness = await createTestBusiness("Manual Booking Other Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestBusiness(otherBusiness.id);
    await cleanupTestUser(owner.id);
    await cleanupTestUser(outsider.id);
  });

  it("creates a new contact and books it in one call, without reimplementing booking logic", async () => {
    const result = await createManualAppointmentInternal(owner.client, business.id, {
      serviceId,
      resourceId,
      startsAt: "2026-09-15T09:00:00Z",
      patientType: "new_patient",
      newContact: { name: "Jordan Lee", email: "jordan@example.test", phone: "555-0100" },
      note: "Prefers a window seat",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.appointmentId).toBeDefined();
    expect(result.contactId).toBeDefined();

    const admin = createAdminClient();
    const { data: appointment } = await admin
      .from("appointments")
      .select("status, patient_type, notes, contact_id")
      .eq("id", result.appointmentId)
      .single();
    expect(appointment?.status).toBe("confirmed");
    expect(appointment?.patient_type).toBe("new_patient");
    expect(appointment?.notes).toBe("Prefers a window seat");
    expect(appointment?.contact_id).toBe(result.contactId);

    const { data: contact } = await admin.from("contacts").select("name, email, phone").eq("id", result.contactId).single();
    expect(contact).toMatchObject({ name: "Jordan Lee", email: "jordan@example.test", phone: "555-0100" });
  });

  it("books an existing contact when existingContactId is supplied", async () => {
    const contact = await createTestContact(business.id, { name: "Morgan Diaz" });
    const result = await createManualAppointmentInternal(owner.client, business.id, {
      serviceId,
      resourceId,
      startsAt: "2026-09-15T10:00:00Z",
      patientType: "existing_patient",
      existingContactId: contact.id,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.contactId).toBe(contact.id);
  });

  it("rejects an existingContactId that belongs to a different business", async () => {
    const foreignContact = await createTestContact(otherBusiness.id, { name: "Foreign Patient" });
    const result = await createManualAppointmentInternal(owner.client, business.id, {
      serviceId,
      resourceId,
      startsAt: "2026-09-15T11:00:00Z",
      existingContactId: foreignContact.id,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_request");
  });

  it("rejects a new contact with a missing name", async () => {
    const result = await createManualAppointmentInternal(owner.client, business.id, {
      serviceId,
      resourceId,
      startsAt: "2026-09-15T12:00:00Z",
      newContact: { name: "" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_request");
  });

  it("rejects when neither an existing nor a new contact is supplied", async () => {
    const result = await createManualAppointmentInternal(owner.client, business.id, {
      serviceId,
      resourceId,
      startsAt: "2026-09-15T13:00:00Z",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_request");
  });

  it("propagates a slot_conflict from the underlying booking engine rather than double-booking", async () => {
    const first = await createManualAppointmentInternal(owner.client, business.id, {
      serviceId,
      resourceId,
      startsAt: "2026-09-16T09:00:00Z",
      newContact: { name: "First Patient" },
    });
    expect(first.ok).toBe(true);

    const second = await createManualAppointmentInternal(owner.client, business.id, {
      serviceId,
      resourceId,
      startsAt: "2026-09-16T09:00:00Z",
      newContact: { name: "Second Patient" },
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("slot_conflict");
  });

  it("rejects a non-member of the business as not_permitted", async () => {
    const result = await createManualAppointmentInternal(outsider.client, business.id, {
      serviceId,
      resourceId,
      startsAt: "2026-09-15T14:00:00Z",
      newContact: { name: "Should Not Book" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
  });
});

describe("searchContactsInternal", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let otherBusiness: TestBusiness;

  beforeAll(async () => {
    owner = await createTestUser("owner-contact-search");
    business = await createTestBusiness("Contact Search Clinic");
    otherBusiness = await createTestBusiness("Contact Search Other Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    await createTestContact(business.id, { name: "Alex Rivera", email: "alex.rivera@example.test", phone: "555-0200" });
    await createTestContact(business.id, { name: "Sam Patel", email: "sam.patel@example.test", phone: "555-0300" });
    await createTestContact(otherBusiness.id, { name: "Alex Rivera Foreign", email: "alex.foreign@example.test" });
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestBusiness(otherBusiness.id);
    await cleanupTestUser(owner.id);
  });

  it("matches by name substring, scoped to the business", async () => {
    const results = await searchContactsInternal(owner.client, business.id, "Rivera");
    expect(results).toHaveLength(1);
    expect(results[0].name).toBe("Alex Rivera");
  });

  it("matches by email and phone substring", async () => {
    const byEmail = await searchContactsInternal(owner.client, business.id, "sam.patel@example.test");
    expect(byEmail.map((c) => c.name)).toContain("Sam Patel");

    const byPhone = await searchContactsInternal(owner.client, business.id, "555-0200");
    expect(byPhone.map((c) => c.name)).toContain("Alex Rivera");
  });

  it("returns an empty array for a blank query", async () => {
    const results = await searchContactsInternal(owner.client, business.id, "   ");
    expect(results).toEqual([]);
  });

  it("never returns another business's contact", async () => {
    const results = await searchContactsInternal(owner.client, business.id, "Foreign");
    expect(results).toEqual([]);
  });
});
