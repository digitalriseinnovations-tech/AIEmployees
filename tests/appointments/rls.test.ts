import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTestEnv } from "@/lib/env";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createTestLocation,
  createTestService,
  createTestResource,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
  type TestLocation,
  type TestService,
  type TestResource,
} from "../setup/fixtures";

// Requires a real Supabase project. Deliberately shares ONE set of 3 users
// / 2 businesses across every tenant-isolation and role-restriction
// assertion in this file (rather than one fresh set per test), to avoid
// repeated hosted-auth signups that could trigger Supabase Auth rate
// limits -- per this task's explicit instruction. All appointment-domain
// fixture rows are created via the admin client (setup, not under test);
// every assertion below uses the real, signed-in, RLS-scoped client.
describe("Appointment AI RLS: tenant isolation and role restriction", () => {
  let ownerA: TestUser;
  let memberA: TestUser;
  let ownerB: TestUser;
  let businessA: TestBusiness;
  let businessB: TestBusiness;
  let locationA: TestLocation;
  let serviceA: TestService;
  let resourceA: TestResource;

  beforeAll(async () => {
    ownerA = await createTestUser("owner-a-rls");
    memberA = await createTestUser("member-a-rls");
    ownerB = await createTestUser("owner-b-rls");
    businessA = await createTestBusiness("RLS Business A");
    businessB = await createTestBusiness("RLS Business B");
    await createMembership(businessA.id, ownerA.id, "owner", "active");
    await createMembership(businessA.id, memberA.id, "member", "active");
    await createMembership(businessB.id, ownerB.id, "owner", "active");

    locationA = await createTestLocation(businessA.id);
    serviceA = await createTestService(businessA.id, locationA.id);
    resourceA = await createTestResource(businessA.id, locationA.id);
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(ownerA.id);
    await cleanupTestUser(memberA.id);
    await cleanupTestUser(ownerB.id);
  });

  const configTables = [
    "locations",
    "services",
    "resources",
    "resource_services",
    "availability_rules",
    "availability_overrides",
  ] as const;
  const allNineTables = [
    ...configTables,
    "appointments",
    "appointment_events",
    "notification_jobs",
  ] as const;

  describe("unauthenticated access", () => {
    for (const table of allNineTables) {
      it(`anon cannot read ${table}`, async () => {
        const env = getTestEnv();
        const anon = createSupabaseJsClient(
          env.NEXT_PUBLIC_SUPABASE_URL,
          env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        );
        const { data, error } = await anon.from(table).select("*");
        expect(error).not.toBeNull();
        expect(error?.code).toBe("42501");
        expect(data).toBeNull();
      });
    }
  });

  describe("cross-business read isolation", () => {
    it("Business B's owner cannot read Business A's location", async () => {
      const { data } = await ownerB.client
        .from("locations")
        .select("*")
        .eq("id", locationA.id);
      expect(data).toEqual([]);
    });

    it("Business B's owner cannot read Business A's resource", async () => {
      const { data } = await ownerB.client
        .from("resources")
        .select("*")
        .eq("id", resourceA.id);
      expect(data).toEqual([]);
    });

    it("Business A's owner can read Business A's location", async () => {
      const { data } = await ownerA.client
        .from("locations")
        .select("*")
        .eq("id", locationA.id);
      expect(data).toHaveLength(1);
    });

    it("Business A's member (not owner) can also read Business A's location", async () => {
      const { data } = await memberA.client
        .from("locations")
        .select("*")
        .eq("id", locationA.id);
      expect(data).toHaveLength(1);
    });
  });

  describe("cross-business appointment isolation", () => {
    let appointmentA: { id: string };

    beforeAll(async () => {
      const admin = createAdminClient();
      const { data } = await admin
        .from("appointments")
        .insert({
          business_id: businessA.id,
          location_id: locationA.id,
          resource_id: resourceA.id,
          service_id: serviceA.id,
          starts_at: "2026-08-10T09:00:00Z",
          ends_at: "2026-08-10T09:30:00Z",
          status: "confirmed",
          source_channel: "website",
        })
        .select("id")
        .single();
      appointmentA = data!;
    });

    it("Business B's owner cannot read Business A's appointment", async () => {
      const { data } = await ownerB.client
        .from("appointments")
        .select("*")
        .eq("id", appointmentA.id);
      expect(data).toEqual([]);
    });

    it("Business A's owner can read Business A's appointment", async () => {
      const { data } = await ownerA.client
        .from("appointments")
        .select("*")
        .eq("id", appointmentA.id);
      expect(data).toHaveLength(1);
    });
  });

  describe("role-restricted writes on configuration tables", () => {
    it("a member (non-owner/admin) cannot create a location", async () => {
      const { error } = await memberA.client.from("locations").insert({
        business_id: businessA.id,
        name: "Member Attempt",
        timezone: "UTC",
      });
      expect(error).not.toBeNull();
    });

    it("an owner can create a location", async () => {
      const { error, data } = await ownerA.client
        .from("locations")
        .insert({
          business_id: businessA.id,
          name: "Owner Created Location",
          timezone: "UTC",
        })
        .select("id")
        .single();
      expect(error).toBeNull();
      expect(data?.id).toBeDefined();
    });

    it("a member cannot update a resource", async () => {
      const { error, data } = await memberA.client
        .from("resources")
        .update({ name: "Renamed By Member" })
        .eq("id", resourceA.id)
        .select();
      // RLS silently filters (no matching row to update) rather than a
      // hard permission-denied error, since UPDATE grant is issued at the
      // table level and RLS narrows which rows match -- assert no row was
      // actually changed.
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });

    it("an owner can update a resource", async () => {
      const { error, data } = await ownerA.client
        .from("resources")
        .update({ name: "Renamed By Owner" })
        .eq("id", resourceA.id)
        .select();
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
      expect(data?.[0]?.name).toBe("Renamed By Owner");
    });

    it("a member cannot delete a service", async () => {
      const { data: memberAttempt } = await memberA.client
        .from("services")
        .delete()
        .eq("id", serviceA.id)
        .select();
      expect(memberAttempt).toEqual([]);

      // Confirm the row genuinely still exists (via admin, bypassing RLS).
      const admin = createAdminClient();
      const { data: stillThere } = await admin
        .from("services")
        .select("id")
        .eq("id", serviceA.id)
        .maybeSingle();
      expect(stillThere?.id).toBe(serviceA.id);
    });
  });

  describe("appointments/appointment_events/notification_jobs have no client write grant in T-005", () => {
    it("an owner cannot directly insert an appointment (booking write path is Sprint B's job)", async () => {
      const { error } = await ownerA.client.from("appointments").insert({
        business_id: businessA.id,
        location_id: locationA.id,
        resource_id: resourceA.id,
        service_id: serviceA.id,
        starts_at: "2026-08-11T09:00:00Z",
        ends_at: "2026-08-11T09:30:00Z",
        status: "held",
        source_channel: "website",
      });
      expect(error).not.toBeNull();
      expect(error?.code).toBe("42501");
    });

    it("an owner cannot directly insert an appointment_event", async () => {
      const { error } = await ownerA.client.from("appointment_events").insert({
        business_id: businessA.id,
        appointment_id: crypto.randomUUID(),
        event_type: "appointment.confirmed",
        actor_type: "staff_user",
      });
      expect(error).not.toBeNull();
      expect(error?.code).toBe("42501");
    });

    it("an owner cannot directly insert a notification_job", async () => {
      const { error } = await ownerA.client.from("notification_jobs").insert({
        business_id: businessA.id,
        appointment_id: crypto.randomUUID(),
        notification_type: "confirmation",
        channel: "email",
        recipient_contact_id: crypto.randomUUID(),
      });
      expect(error).not.toBeNull();
      expect(error?.code).toBe("42501");
    });
  });
});
