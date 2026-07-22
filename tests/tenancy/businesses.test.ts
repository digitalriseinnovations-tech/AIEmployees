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
describe("businesses RLS", () => {
  let userA: TestUser;
  let userB: TestUser;
  let businessA: TestBusiness;
  let businessB: TestBusiness;

  beforeAll(async () => {
    userA = await createTestUser("user-a-biz");
    userB = await createTestUser("user-b-biz");
    businessA = await createTestBusiness("Business A");
    businessB = await createTestBusiness("Business B");
    await createMembership(businessA.id, userA.id, "owner", "active");
    await createMembership(businessB.id, userB.id, "owner", "active");
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(userA.id);
    await cleanupTestUser(userB.id);
  });

  it("unauthenticated access cannot read businesses", async () => {
    const env = getTestEnv();
    const anon = createSupabaseJsClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    );
    // No table-level GRANT was ever issued to `anon` (see the RLS policies
    // migration) — Postgres denies this at the privilege level before RLS
    // is even evaluated, which is a stronger guarantee than an RLS-filtered
    // empty result would be. That shows up as a permission-denied error,
    // not a null error with empty data.
    const { data, error } = await anon.from("businesses").select("*");
    expect(error).not.toBeNull();
    expect(error?.code).toBe("42501");
    expect(data).toBeNull();
  });

  it("User A cannot read Business B (owned by User B)", async () => {
    const { data } = await userA.client.from("businesses").select("*").eq("id", businessB.id);
    expect(data).toEqual([]);
  });

  it("User A can read Business A where User A has an active membership", async () => {
    const { data } = await userA.client.from("businesses").select("*").eq("id", businessA.id);
    expect(data).toHaveLength(1);
    expect(data?.[0]?.id).toBe(businessA.id);
  });

  it("an invited membership does not grant business access", async () => {
    const invitedUser = await createTestUser("user-invited");
    await createMembership(businessA.id, invitedUser.id, "member", "invited");
    const { data } = await invitedUser.client
      .from("businesses")
      .select("*")
      .eq("id", businessA.id);
    expect(data).toEqual([]);
    await cleanupTestUser(invitedUser.id);
  });

  it("a suspended membership does not grant business access", async () => {
    const suspendedUser = await createTestUser("user-suspended");
    await createMembership(businessA.id, suspendedUser.id, "member", "suspended");
    const { data } = await suspendedUser.client
      .from("businesses")
      .select("*")
      .eq("id", businessA.id);
    expect(data).toEqual([]);
    await cleanupTestUser(suspendedUser.id);
  });

  it("a removed membership does not grant business access", async () => {
    const removedUser = await createTestUser("user-removed");
    await createMembership(businessA.id, removedUser.id, "member", "removed");
    const { data } = await removedUser.client
      .from("businesses")
      .select("*")
      .eq("id", businessA.id);
    expect(data).toEqual([]);
    await cleanupTestUser(removedUser.id);
  });

  it("duplicate business slugs are rejected", async () => {
    const admin = createAdminClient();
    const { error } = await admin
      .from("businesses")
      .insert({ name: "Duplicate", slug: businessA.slug, timezone: "UTC" });
    expect(error).not.toBeNull();
  });
});
