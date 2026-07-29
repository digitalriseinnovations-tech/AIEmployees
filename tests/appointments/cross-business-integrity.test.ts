import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createTestBusiness,
  createTestLocation,
  createTestService,
  createTestResource,
  cleanupTestBusiness,
  type TestBusiness,
  type TestLocation,
  type TestService,
  type TestResource,
} from "../setup/fixtures";

// Requires a real Supabase project. Admin-client only -- proving that
// cross-business references are structurally impossible via the composite
// (business_id, ...) foreign keys, independent of RLS or application
// convention. See docs/appointment-ai/03-DATA-MODEL.md and the T-005
// implementation report for the exact constraint shapes.
describe("Appointment AI cross-business referential integrity", () => {
  let businessA: TestBusiness;
  let businessB: TestBusiness;
  let locationA: TestLocation;
  let locationB: TestLocation;
  let serviceA: TestService;
  let serviceB: TestService;
  let resourceA: TestResource;
  let resourceB: TestResource;

  beforeAll(async () => {
    businessA = await createTestBusiness("Cross Biz A");
    businessB = await createTestBusiness("Cross Biz B");
    locationA = await createTestLocation(businessA.id);
    locationB = await createTestLocation(businessB.id);
    serviceA = await createTestService(businessA.id, locationA.id);
    serviceB = await createTestService(businessB.id, locationB.id);
    resourceA = await createTestResource(businessA.id, locationA.id);
    resourceB = await createTestResource(businessB.id, locationB.id);
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
  });

  it("a service cannot reference a location from a different business", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("services").insert({
      business_id: businessA.id,
      location_id: locationB.id, // belongs to Business B
      name: "Cross-tenant service",
      duration_minutes: 30,
    });
    expect(error).not.toBeNull();
  });

  it("a resource cannot reference a location from a different business", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("resources").insert({
      business_id: businessA.id,
      location_id: locationB.id,
      name: "Cross-tenant resource",
      resource_type: "person",
    });
    expect(error).not.toBeNull();
  });

  it("resource_services cannot connect a resource and service from different businesses (A resource / B service)", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("resource_services").insert({
      business_id: businessA.id,
      resource_id: resourceA.id,
      service_id: serviceB.id, // belongs to Business B
    });
    expect(error).not.toBeNull();
  });

  it("resource_services cannot connect a resource and service from different businesses (B resource / A service)", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("resource_services").insert({
      business_id: businessB.id,
      resource_id: resourceB.id,
      service_id: serviceA.id,
    });
    expect(error).not.toBeNull();
  });

  it("resource_services rejects a business_id that matches neither the resource's nor the service's own business", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("resource_services").insert({
      business_id: businessA.id,
      resource_id: resourceA.id, // A's own resource
      service_id: serviceB.id, // but B's service -- business_id can't satisfy both composite FKs
    });
    expect(error).not.toBeNull();
  });

  it("availability_rules cannot reference a resource from a different business", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("availability_rules").insert({
      business_id: businessA.id,
      resource_id: resourceB.id,
      day_of_week: 1,
      start_time: "09:00",
      end_time: "17:00",
    });
    expect(error).not.toBeNull();
  });

  it("availability_overrides cannot reference a resource from a different business", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("availability_overrides").insert({
      business_id: businessA.id,
      resource_id: resourceB.id,
      override_type: "blocked",
      starts_at: "2026-08-01T09:00:00Z",
      ends_at: "2026-08-01T17:00:00Z",
    });
    expect(error).not.toBeNull();
  });

  it("an appointment cannot combine a location from A with a resource from B", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("appointments").insert({
      business_id: businessA.id,
      location_id: locationA.id,
      resource_id: resourceB.id,
      service_id: serviceA.id,
      starts_at: "2026-08-01T09:00:00Z",
      ends_at: "2026-08-01T09:30:00Z",
      status: "held",
      source_channel: "website",
    });
    expect(error).not.toBeNull();
  });

  it("an appointment cannot combine a resource from A with a service from B", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("appointments").insert({
      business_id: businessA.id,
      location_id: locationA.id,
      resource_id: resourceA.id,
      service_id: serviceB.id,
      starts_at: "2026-08-01T09:00:00Z",
      ends_at: "2026-08-01T09:30:00Z",
      status: "held",
      source_channel: "website",
    });
    expect(error).not.toBeNull();
  });

  it("an appointment cannot be inserted under Business B's business_id while referencing Business A's location/resource/service", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("appointments").insert({
      business_id: businessB.id,
      location_id: locationA.id,
      resource_id: resourceA.id,
      service_id: serviceA.id,
      starts_at: "2026-08-01T09:00:00Z",
      ends_at: "2026-08-01T09:30:00Z",
      status: "held",
      source_channel: "website",
    });
    expect(error).not.toBeNull();
  });

  it("a fully consistent same-business appointment is accepted", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("appointments").insert({
      business_id: businessA.id,
      location_id: locationA.id,
      resource_id: resourceA.id,
      service_id: serviceA.id,
      starts_at: "2026-08-06T09:00:00Z",
      ends_at: "2026-08-06T09:30:00Z",
      status: "held",
      source_channel: "website",
    });
    expect(error).toBeNull();
  });

  it("appointment_events cannot be attached to another business's appointment", async () => {
    const admin = createAdminClient();
    const { data: apptA } = await admin
      .from("appointments")
      .insert({
        business_id: businessA.id,
        location_id: locationA.id,
        resource_id: resourceA.id,
        service_id: serviceA.id,
        starts_at: "2026-08-07T09:00:00Z",
        ends_at: "2026-08-07T09:30:00Z",
        status: "confirmed",
        source_channel: "website",
      })
      .select("id")
      .single();

    const { error } = await admin.from("appointment_events").insert({
      business_id: businessB.id, // wrong business for apptA
      appointment_id: apptA!.id,
      event_type: "appointment.confirmed",
      actor_type: "system",
    });
    expect(error).not.toBeNull();
  });

  it("notification_jobs cannot be attached to another business's appointment", async () => {
    const admin = createAdminClient();
    const { data: apptA } = await admin
      .from("appointments")
      .insert({
        business_id: businessA.id,
        location_id: locationA.id,
        resource_id: resourceA.id,
        service_id: serviceA.id,
        starts_at: "2026-08-08T09:00:00Z",
        ends_at: "2026-08-08T09:30:00Z",
        status: "confirmed",
        source_channel: "website",
      })
      .select("id")
      .single();

    const { error } = await admin.from("notification_jobs").insert({
      business_id: businessB.id,
      appointment_id: apptA!.id,
      notification_type: "confirmation",
      channel: "email",
      recipient_contact_id: crypto.randomUUID(),
    });
    expect(error).not.toBeNull();
  });
});
