import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createTestBusiness,
  createTestLocation,
  createTestService,
  createTestResource,
  createTestContact,
  cleanupTestBusiness,
  type TestBusiness,
  type TestLocation,
  type TestService,
  type TestResource,
} from "../setup/fixtures";

// Requires a real Supabase project. Admin-client only -- these tests prove
// table/column constraints exist and hold, independent of RLS (covered
// separately in tests/appointments/rls.test.ts). No auth users are created
// in this file, per the instruction to avoid unnecessary hosted-auth load.
describe("Appointment AI schema constraints", () => {
  let business: TestBusiness;
  let location: TestLocation;
  let service: TestService;
  let resource: TestResource;

  beforeAll(async () => {
    business = await createTestBusiness("Schema Test Clinic");
    location = await createTestLocation(business.id);
    service = await createTestService(business.id, location.id);
    resource = await createTestResource(business.id, location.id);
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
  });

  describe("locations", () => {
    it("requires a timezone", async () => {
      const admin = createAdminClient();
      const { error } = await admin
        .from("locations")
        // @ts-expect-error -- deliberately omitting a required column
        .insert({ business_id: business.id, name: "No TZ" });
      expect(error).not.toBeNull();
    });
  });

  describe("services", () => {
    it("rejects a non-positive duration", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("services").insert({
        business_id: business.id,
        location_id: location.id,
        name: "Bad Duration",
        duration_minutes: 0,
      });
      expect(error).not.toBeNull();
    });

    it("rejects a negative buffer", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("services").insert({
        business_id: business.id,
        location_id: location.id,
        name: "Bad Buffer",
        duration_minutes: 30,
        buffer_before_minutes: -5,
      });
      expect(error).not.toBeNull();
    });

    it("accepts a valid service", async () => {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("services")
        .insert({
          business_id: business.id,
          location_id: location.id,
          name: "Valid Service",
          duration_minutes: 45,
        })
        .select("id")
        .single();
      expect(error).toBeNull();
      expect(data?.id).toBeDefined();
    });
  });

  describe("resources", () => {
    it("rejects an invalid resource_type", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("resources").insert({
        business_id: business.id,
        location_id: location.id,
        name: "Bad Type",
        resource_type: "robot",
      });
      expect(error).not.toBeNull();
    });
  });

  describe("resource_services", () => {
    it("rejects a duplicate (resource_id, service_id) pair", async () => {
      const admin = createAdminClient();
      const first = await admin.from("resource_services").insert({
        business_id: business.id,
        resource_id: resource.id,
        service_id: service.id,
      });
      expect(first.error).toBeNull();

      const second = await admin.from("resource_services").insert({
        business_id: business.id,
        resource_id: resource.id,
        service_id: service.id,
      });
      expect(second.error).not.toBeNull();
    });
  });

  describe("availability_rules", () => {
    it("rejects an out-of-range day_of_week", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("availability_rules").insert({
        business_id: business.id,
        resource_id: resource.id,
        day_of_week: 7,
        start_time: "09:00",
        end_time: "17:00",
      });
      expect(error).not.toBeNull();
    });

    it("rejects end_time before start_time", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("availability_rules").insert({
        business_id: business.id,
        resource_id: resource.id,
        day_of_week: 1,
        start_time: "17:00",
        end_time: "09:00",
      });
      expect(error).not.toBeNull();
    });

    it("accepts a valid weekly rule", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("availability_rules").insert({
        business_id: business.id,
        resource_id: resource.id,
        day_of_week: 1,
        start_time: "09:00",
        end_time: "17:00",
      });
      expect(error).toBeNull();
    });
  });

  describe("availability_overrides", () => {
    it("rejects an invalid override_type", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("availability_overrides").insert({
        business_id: business.id,
        resource_id: resource.id,
        override_type: "holiday",
        starts_at: "2026-08-01T09:00:00Z",
        ends_at: "2026-08-01T17:00:00Z",
      });
      expect(error).not.toBeNull();
    });

    it("rejects ends_at before starts_at", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("availability_overrides").insert({
        business_id: business.id,
        resource_id: resource.id,
        override_type: "blocked",
        starts_at: "2026-08-01T17:00:00Z",
        ends_at: "2026-08-01T09:00:00Z",
      });
      expect(error).not.toBeNull();
    });
  });

  describe("appointments", () => {
    it("rejects an invalid status", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("appointments").insert({
        business_id: business.id,
        location_id: location.id,
        resource_id: resource.id,
        service_id: service.id,
        starts_at: "2026-08-01T09:00:00Z",
        ends_at: "2026-08-01T09:30:00Z",
        status: "booked",
        source_channel: "website",
      });
      expect(error).not.toBeNull();
    });

    it("rejects an invalid source_channel", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("appointments").insert({
        business_id: business.id,
        location_id: location.id,
        resource_id: resource.id,
        service_id: service.id,
        starts_at: "2026-08-01T09:00:00Z",
        ends_at: "2026-08-01T09:30:00Z",
        status: "held",
        source_channel: "carrier_pigeon",
      });
      expect(error).not.toBeNull();
    });

    it("rejects ends_at before starts_at", async () => {
      const admin = createAdminClient();
      const { error } = await admin.from("appointments").insert({
        business_id: business.id,
        location_id: location.id,
        resource_id: resource.id,
        service_id: service.id,
        starts_at: "2026-08-01T09:30:00Z",
        ends_at: "2026-08-01T09:00:00Z",
        status: "held",
        source_channel: "website",
      });
      expect(error).not.toBeNull();
    });

    it("accepts a valid held appointment with no contact yet", async () => {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("appointments")
        .insert({
          business_id: business.id,
          location_id: location.id,
          resource_id: resource.id,
          service_id: service.id,
          starts_at: "2026-08-02T09:00:00Z",
          ends_at: "2026-08-02T09:30:00Z",
          status: "held",
          held_until: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
          source_channel: "website",
        })
        .select("id, contact_id, lead_id, source_conversation_id")
        .single();
      expect(error).toBeNull();
      expect(data?.contact_id).toBeNull();
      expect(data?.lead_id).toBeNull();
      expect(data?.source_conversation_id).toBeNull();
    });
  });

  describe("appointment_events", () => {
    it("rejects an invalid event_type", async () => {
      const admin = createAdminClient();
      const { data: appt } = await admin
        .from("appointments")
        .insert({
          business_id: business.id,
          location_id: location.id,
          resource_id: resource.id,
          service_id: service.id,
          starts_at: "2026-08-03T09:00:00Z",
          ends_at: "2026-08-03T09:30:00Z",
          status: "confirmed",
          source_channel: "website",
        })
        .select("id")
        .single();

      const { error } = await admin.from("appointment_events").insert({
        business_id: business.id,
        appointment_id: appt!.id,
        event_type: "appointment.teleported",
        actor_type: "system",
      });
      expect(error).not.toBeNull();
    });
  });

  describe("notification_jobs", () => {
    it("rejects an invalid channel", async () => {
      const admin = createAdminClient();
      const { data: appt } = await admin
        .from("appointments")
        .insert({
          business_id: business.id,
          location_id: location.id,
          resource_id: resource.id,
          service_id: service.id,
          starts_at: "2026-08-04T09:00:00Z",
          ends_at: "2026-08-04T09:30:00Z",
          status: "confirmed",
          source_channel: "website",
        })
        .select("id")
        .single();

      const { error } = await admin.from("notification_jobs").insert({
        business_id: business.id,
        appointment_id: appt!.id,
        notification_type: "confirmation",
        channel: "carrier_pigeon",
        recipient_contact_id: crypto.randomUUID(),
      });
      expect(error).not.toBeNull();
    });

    it("accepts a valid pending confirmation job", async () => {
      const admin = createAdminClient();
      const contact = await createTestContact(business.id);
      const { data: appt } = await admin
        .from("appointments")
        .insert({
          business_id: business.id,
          location_id: location.id,
          resource_id: resource.id,
          service_id: service.id,
          starts_at: "2026-08-05T09:00:00Z",
          ends_at: "2026-08-05T09:30:00Z",
          status: "confirmed",
          source_channel: "website",
        })
        .select("id")
        .single();

      const { data, error } = await admin
        .from("notification_jobs")
        .insert({
          business_id: business.id,
          appointment_id: appt!.id,
          notification_type: "confirmation",
          channel: "email",
          recipient_contact_id: contact.id,
        })
        .select("status, attempt_count")
        .single();
      expect(error).toBeNull();
      expect(data?.status).toBe("pending");
      expect(data?.attempt_count).toBe(0);
    });
  });
});
