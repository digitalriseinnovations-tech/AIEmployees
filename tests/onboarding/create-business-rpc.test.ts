import { describe, expect, it, afterAll } from "vitest";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTestEnv } from "@/lib/env";
import { listAccessibleBusinessesInternal } from "@/lib/auth/tenant-context-internal";
import {
  createTestUser,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
} from "../setup/fixtures";

// Requires a real Supabase project. Calls the RPC directly via a real
// signed-in client -- no Next.js request scope is needed for this (unlike
// the Server Actions that also call it), since a raw Supabase client RPC
// call needs nothing from next/headers.
describe("create_business_with_owner RPC", () => {
  const createdUsers: TestUser[] = [];
  const createdBusinessIds: string[] = [];

  afterAll(async () => {
    // audit_events.business_id/actor_user_id are ON DELETE SET NULL by
    // design (an audit trail should survive deletion of what it
    // references) -- so cleaning up test data here explicitly, before
    // deleting the businesses/users, keeps the hosted dev project tidy
    // rather than accumulating orphaned (business_id=null) test rows.
    const admin = createAdminClient();
    if (createdBusinessIds.length > 0) {
      await admin
        .from("audit_events")
        .delete()
        .in("business_id", createdBusinessIds);
    }

    for (const businessId of createdBusinessIds) {
      await cleanupTestBusiness(businessId);
    }
    for (const user of createdUsers) {
      await cleanupTestUser(user.id);
    }
  });

  async function countRowsForUser(userId: string) {
    const admin = createAdminClient();
    const { count: businessCount } = await admin
      .from("businesses")
      .select("id", { count: "exact", head: true })
      .eq("created_by", userId);
    const { count: membershipCount } = await admin
      .from("business_memberships")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);
    return {
      businessCount: businessCount ?? 0,
      membershipCount: membershipCount ?? 0,
    };
  }

  it("creates exactly one business", async () => {
    const user = await createTestUser("rpc-user-count-biz");
    createdUsers.push(user);

    const { data, error } = await user.client.rpc(
      "create_business_with_owner",
      { p_name: "Test Clinic", p_timezone: "UTC" },
    );
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    createdBusinessIds.push(data![0].business_id);

    const { businessCount } = await countRowsForUser(user.id);
    expect(businessCount).toBe(1);
  });

  it("creates exactly one active owner membership", async () => {
    const user = await createTestUser("rpc-user-count-mem");
    createdUsers.push(user);

    const { data, error } = await user.client.rpc(
      "create_business_with_owner",
      { p_name: "Test Clinic 2" },
    );
    expect(error).toBeNull();
    createdBusinessIds.push(data![0].business_id);

    const admin = createAdminClient();
    const { data: memberships } = await admin
      .from("business_memberships")
      .select("role, status")
      .eq("user_id", user.id);
    expect(memberships).toHaveLength(1);
    expect(memberships?.[0]).toEqual({ role: "owner", status: "active" });
  });

  it("creates no business or membership when the input is invalid (atomicity of the failure path)", async () => {
    // A true mid-transaction fault injection isn't practical to construct
    // from outside the function (role/status/business_id are all derived
    // internally, not passable in a way that could fail the second insert
    // independently). This instead proves the realistic failure mode --
    // invalid input -- never leaves a partial row (an orphaned business
    // with no membership, or vice versa) behind.
    const user = await createTestUser("rpc-user-atomic");
    createdUsers.push(user);

    const { error } = await user.client.rpc("create_business_with_owner", {
      p_name: "   ",
    });
    expect(error).not.toBeNull();

    const { businessCount, membershipCount } = await countRowsForUser(
      user.id,
    );
    expect(businessCount).toBe(0);
    expect(membershipCount).toBe(0);
  });

  it("always assigns role=owner, status=active -- there is no parameter to forge either", async () => {
    const user = await createTestUser("rpc-user-forge-role");
    createdUsers.push(user);

    const { data, error } = await user.client.rpc(
      "create_business_with_owner",
      { p_name: "Forge Role Clinic" },
    );
    expect(error).toBeNull();
    createdBusinessIds.push(data![0].business_id);

    const admin = createAdminClient();
    const { data: membership } = await admin
      .from("business_memberships")
      .select("role, status, user_id")
      .eq("id", data![0].membership_id)
      .single();
    expect(membership?.role).toBe("owner");
    expect(membership?.status).toBe("active");
    expect(membership?.user_id).toBe(user.id);
  });

  it("always attributes the business to the caller -- there is no user-id parameter to forge", async () => {
    const userA = await createTestUser("rpc-user-a-identity");
    const userB = await createTestUser("rpc-user-b-identity");
    createdUsers.push(userA, userB);

    const { data, error } = await userA.client.rpc(
      "create_business_with_owner",
      { p_name: "Owned By A" },
    );
    expect(error).toBeNull();
    createdBusinessIds.push(data![0].business_id);

    const admin = createAdminClient();
    const { data: business } = await admin
      .from("businesses")
      .select("created_by")
      .eq("id", data![0].business_id)
      .single();
    expect(business?.created_by).toBe(userA.id);
    expect(business?.created_by).not.toBe(userB.id);
  });

  it("logs business.created and business_membership.created atomically with the rows", async () => {
    const user = await createTestUser("rpc-user-audit");
    createdUsers.push(user);

    const { data, error } = await user.client.rpc(
      "create_business_with_owner",
      { p_name: "Audited Clinic" },
    );
    expect(error).toBeNull();
    createdBusinessIds.push(data![0].business_id);

    const admin = createAdminClient();
    const { data: events } = await admin
      .from("audit_events")
      .select("event_type")
      .eq("business_id", data![0].business_id)
      .order("event_type");
    expect(events?.map((e) => e.event_type).sort()).toEqual([
      "business.created",
      "business_membership.created",
    ]);
  });

  it("unauthenticated callers cannot invoke the RPC", async () => {
    const env = getTestEnv();
    const anon = createSupabaseJsClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    );
    const { error } = await anon.rpc("create_business_with_owner", {
      p_name: "Should Not Exist",
    });
    expect(error).not.toBeNull();
  });

  it("a user with more than one active membership is handled without error (no select-business UI in T-003 -- workspace picks deterministically)", async () => {
    // The RPC itself doesn't enforce "one business per user" -- that's an
    // application-layer (Server Action + page redirect) decision, not a
    // data-integrity rule, so a user CAN end up with more than one active
    // membership (e.g. once a future task adds ways to belong to more than
    // one business). This confirms listAccessibleBusinesses (already
    // tested in T-002) still returns a usable list in that case, since the
    // workspace page depends on that not erroring.
    const user = await createTestUser("rpc-user-multi");
    createdUsers.push(user);

    const first = await user.client.rpc("create_business_with_owner", {
      p_name: "Multi One",
    });
    const second = await user.client.rpc("create_business_with_owner", {
      p_name: "Multi Two",
    });
    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    createdBusinessIds.push(
      first.data![0].business_id,
      second.data![0].business_id,
    );

    const result = await listAccessibleBusinessesInternal(user.client);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.length).toBeGreaterThanOrEqual(2);
    }
  });
});
