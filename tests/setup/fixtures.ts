import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTestEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Test fixtures for the tenant-isolation suite. Requires a real Supabase
 * project (local via `supabase start`, or hosted) — see
 * docs/implementation/T-001-IMPLEMENTATION-REPORT.md for the exact
 * command and required environment variables. These fixtures use the
 * service-role admin client only to SET UP scenarios (create users,
 * businesses, memberships); every actual assertion in the test files uses
 * a signed-in, RLS-scoped client obtained from createTestUser(), never the
 * admin client.
 */

export type TestUser = {
  id: string;
  email: string;
  client: ReturnType<typeof createSupabaseJsClient<Database>>;
};

export type TestBusiness = {
  id: string;
  slug: string;
};

export async function createTestUser(emailPrefix: string): Promise<TestUser> {
  const admin = createAdminClient();
  const env = getTestEnv();
  const email = `${emailPrefix}-${crypto.randomUUID()}@example.test`;
  const password = crypto.randomUUID();

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) {
    throw new Error(`Failed to create test user "${emailPrefix}": ${error?.message}`);
  }

  const client = createSupabaseJsClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
  const { error: signInError } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (signInError) {
    throw new Error(`Failed to sign in test user "${emailPrefix}": ${signInError.message}`);
  }

  return { id: data.user.id, email, client };
}

export async function createTestBusiness(name: string): Promise<TestBusiness> {
  const admin = createAdminClient();
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;

  const { data, error } = await admin
    .from("businesses")
    .insert({ name, slug, timezone: "UTC" })
    .select("id, slug")
    .single();

  if (error || !data) {
    throw new Error(`Failed to create test business "${name}": ${error?.message}`);
  }
  return data;
}

export async function createMembership(
  businessId: string,
  userId: string,
  role: "owner" | "admin" | "member",
  status: "invited" | "active" | "suspended" | "removed",
) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("business_memberships")
    .insert({
      business_id: businessId,
      user_id: userId,
      role,
      status,
      joined_at: status === "active" ? new Date().toISOString() : null,
    })
    .select("id, business_id, user_id, role, status")
    .single();
  if (error || !data) {
    throw new Error(`Failed to create test membership: ${error?.message}`);
  }
  return data;
}

export async function cleanupTestUser(userId: string) {
  const admin = createAdminClient();
  await admin.auth.admin.deleteUser(userId);
}

export async function cleanupTestBusiness(businessId: string) {
  const admin = createAdminClient();
  // Cascades to every Appointment AI table (locations, services, resources,
  // resource_services, availability_rules, availability_overrides,
  // appointments, appointment_events, notification_jobs) via their own
  // business_id ON DELETE CASCADE -- verified empirically (2026-07-25) that
  // this succeeds cleanly despite services/resources/appointments also
  // holding an ON DELETE RESTRICT foreign key to locations: Postgres
  // resolves the cascade from businesses before re-checking the RESTRICT
  // constraint, so no explicit child cleanup or DEFERRABLE declaration is
  // required. No standalone cleanupTestLocation/cleanupTestResource/etc.
  // helpers are needed as a result.
  await admin.from("businesses").delete().eq("id", businessId);
}

// ---------------------------------------------------------------------
// T-005: Appointment AI domain fixtures. All admin-client inserts (RLS is
// not under test when creating fixture data) -- only the RLS/tenancy test
// file uses createTestUser()-issued authenticated clients directly to
// assert policy behavior.
// ---------------------------------------------------------------------

export type TestLocation = { id: string; business_id: string };
export type TestService = { id: string; business_id: string };
export type TestResource = { id: string; business_id: string };

export async function createTestLocation(
  businessId: string,
  overrides: Partial<{ name: string; timezone: string }> = {},
): Promise<TestLocation> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("locations")
    .insert({
      business_id: businessId,
      name: overrides.name ?? "Main Location",
      timezone: overrides.timezone ?? "UTC",
    })
    .select("id, business_id")
    .single();
  if (error || !data) {
    throw new Error(`Failed to create test location: ${error?.message}`);
  }
  return data;
}

export async function createTestService(
  businessId: string,
  locationId: string,
  overrides: Partial<{ name: string; durationMinutes: number }> = {},
): Promise<TestService> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("services")
    .insert({
      business_id: businessId,
      location_id: locationId,
      name: overrides.name ?? "Consultation",
      duration_minutes: overrides.durationMinutes ?? 30,
    })
    .select("id, business_id")
    .single();
  if (error || !data) {
    throw new Error(`Failed to create test service: ${error?.message}`);
  }
  return data;
}

export async function createTestResource(
  businessId: string,
  locationId: string,
  overrides: Partial<{ name: string; resourceType: "person" | "asset" }> = {},
): Promise<TestResource> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("resources")
    .insert({
      business_id: businessId,
      location_id: locationId,
      name: overrides.name ?? "Dr. Test",
      resource_type: overrides.resourceType ?? "person",
    })
    .select("id, business_id")
    .single();
  if (error || !data) {
    throw new Error(`Failed to create test resource: ${error?.message}`);
  }
  return data;
}

/**
 * Creates one location + one service + one resource + the resource_services
 * capability link for a business, in one call -- the minimum viable
 * "this business can be booked" setup most tests need.
 */
export async function createAppointmentDomainSetup(businessId: string) {
  const location = await createTestLocation(businessId);
  const service = await createTestService(businessId, location.id);
  const resource = await createTestResource(businessId, location.id);

  const admin = createAdminClient();
  const { error } = await admin.from("resource_services").insert({
    business_id: businessId,
    resource_id: resource.id,
    service_id: service.id,
  });
  if (error) {
    throw new Error(`Failed to link resource to service: ${error.message}`);
  }

  return { location, service, resource };
}

export async function createTestAvailabilityRule(
  businessId: string,
  resourceId: string,
  overrides: Partial<{ dayOfWeek: number; startTime: string; endTime: string }> = {},
) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("availability_rules")
    .insert({
      business_id: businessId,
      resource_id: resourceId,
      day_of_week: overrides.dayOfWeek ?? 0,
      start_time: overrides.startTime ?? "00:00",
      end_time: overrides.endTime ?? "23:59",
    })
    .select("id, business_id, resource_id")
    .single();
  if (error || !data) {
    throw new Error(`Failed to create test availability rule: ${error?.message}`);
  }
  return data;
}

/**
 * createAppointmentDomainSetup() plus a wide-open (every day of week,
 * 00:00-23:59) availability rule for the resource -- useful for RPC/booking
 * tests that just need "some slot is always available" without caring
 * about exact scheduling, as distinct from availability.test.ts's own
 * fixtures, which deliberately create narrow, specific rules to test the
 * computation itself.
 */
export async function createBookableAppointmentDomainSetup(businessId: string) {
  const setup = await createAppointmentDomainSetup(businessId);
  for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek++) {
    await createTestAvailabilityRule(businessId, setup.resource.id, { dayOfWeek });
  }
  return setup;
}

// ---------------------------------------------------------------------
// T-008: contacts fixture. appointments.contact_id and
// notification_jobs.recipient_contact_id now have real composite foreign
// keys to contacts(business_id, id) -- a random uuid is no longer a valid
// stand-in contact_id anywhere confirm/complete/etc. is expected to
// succeed.
// ---------------------------------------------------------------------

export type TestContact = { id: string; business_id: string };

export async function createTestContact(
  businessId: string,
  overrides: Partial<{ name: string; email: string; phone: string }> = {},
): Promise<TestContact> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("contacts")
    .insert({
      business_id: businessId,
      name: overrides.name ?? "Test Patient",
      email: overrides.email ?? `patient-${crypto.randomUUID()}@example.test`,
      phone: overrides.phone,
    })
    .select("id, business_id")
    .single();
  if (error || !data) {
    throw new Error(`Failed to create test contact: ${error?.message}`);
  }
  return data;
}
