import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTestEnv } from "@/lib/env";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

// Requires a real Supabase project — see
// docs/implementation/T-001-IMPLEMENTATION-REPORT.md for the exact command.
describe("business_memberships RLS", () => {
  let userA: TestUser;
  let userB: TestUser;
  let businessA: TestBusiness;

  beforeAll(async () => {
    userA = await createTestUser("user-a-mem");
    userB = await createTestUser("user-b-mem");
    businessA = await createTestBusiness("Business A Mem");
    await createMembership(businessA.id, userA.id, "owner", "active");
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestUser(userA.id);
    await cleanupTestUser(userB.id);
  });

  it("unauthenticated users cannot read memberships", async () => {
    const env = getTestEnv();
    const anon = createSupabaseJsClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    );
    // Same reasoning as the equivalent businesses.test.ts assertion: no
    // table-level GRANT was ever issued to `anon`, so Postgres denies at
    // the privilege level (permission-denied error) before RLS runs at all.
    const { data, error } = await anon.from("business_memberships").select("*");
    expect(error).not.toBeNull();
    expect(error?.code).toBe("42501");
    expect(data).toBeNull();
  });

  it("a user can read their own membership records", async () => {
    const { data } = await userA.client
      .from("business_memberships")
      .select("*")
      .eq("user_id", userA.id);
    expect(data).toHaveLength(1);
  });

  it("a user cannot read another user's membership records", async () => {
    const { data } = await userB.client
      .from("business_memberships")
      .select("*")
      .eq("user_id", userA.id);
    expect(data).toEqual([]);
  });

  it("duplicate business memberships are rejected", async () => {
    const admin = createAdminClient();
    const { error } = await admin.from("business_memberships").insert({
      business_id: businessA.id,
      user_id: userA.id,
      role: "member",
      status: "active",
    });
    expect(error).not.toBeNull();
  });
});
