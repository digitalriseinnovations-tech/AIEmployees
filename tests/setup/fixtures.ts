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
  await admin.from("businesses").delete().eq("id", businessId);
}
