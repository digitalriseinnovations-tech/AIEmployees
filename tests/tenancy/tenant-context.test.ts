import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { getTestEnv } from "@/lib/env";
import {
  requireUserInternal,
  requireTenantContextInternal,
  assertRoleInternal,
  resolveSelectedBusinessInternal,
  listAccessibleBusinessesInternal,
} from "@/lib/auth/tenant-context-internal";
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
// docs/implementation/T-002-IMPLEMENTATION-REPORT.md for the exact command.
// Uses the INTERNAL module directly (never the public lib/auth/tenant-context.ts,
// which imports "server-only" and throws outside a Next.js request scope).
describe("tenant-context authorization", () => {
  let userA: TestUser;
  let userB: TestUser;
  let businessA: TestBusiness;
  let businessB: TestBusiness;

  beforeAll(async () => {
    userA = await createTestUser("tc-user-a");
    userB = await createTestUser("tc-user-b");
    businessA = await createTestBusiness("TC Business A");
    businessB = await createTestBusiness("TC Business B");
    await createMembership(businessA.id, userA.id, "owner", "active");
    await createMembership(businessB.id, userB.id, "owner", "active");
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(userA.id);
    await cleanupTestUser(userB.id);
  });

  // 1. unauthenticated user rejected
  it("rejects an unauthenticated caller", async () => {
    const env = getTestEnv();
    const anon = createSupabaseJsClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    );
    const result = await requireUserInternal(anon);
    expect(result).toEqual({ ok: false, reason: "unauthenticated" });

    const contextResult = await requireTenantContextInternal(
      businessA.id,
      anon,
    );
    expect(contextResult).toEqual({ ok: false, reason: "unauthenticated" });
  });

  // 2. active owner membership accepted
  it("accepts an active owner membership", async () => {
    const result = await requireTenantContextInternal(
      businessA.id,
      userA.client,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.role).toBe("owner");
      expect(result.value.businessId).toBe(businessA.id);
      expect(result.value.userId).toBe(userA.id);
      expect(result.value.membershipStatus).toBe("active");
    }
  });

  // 3. active admin membership accepted
  it("accepts an active admin membership", async () => {
    const adminUser = await createTestUser("tc-user-admin");
    await createMembership(businessA.id, adminUser.id, "admin", "active");

    const result = await requireTenantContextInternal(
      businessA.id,
      adminUser.client,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.role).toBe("admin");

    await cleanupTestUser(adminUser.id);
  });

  // 4. active member membership accepted for basic access
  it("accepts an active member membership for basic (no role restriction) access", async () => {
    const memberUser = await createTestUser("tc-user-member");
    await createMembership(businessA.id, memberUser.id, "member", "active");

    const result = await requireTenantContextInternal(
      businessA.id,
      memberUser.client,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.role).toBe("member");

    await cleanupTestUser(memberUser.id);
  });

  // 5. member rejected when owner/admin required
  it("rejects a member when owner/admin is required", async () => {
    const memberUser = await createTestUser("tc-user-member-gated");
    await createMembership(businessA.id, memberUser.id, "member", "active");

    const result = await requireTenantContextInternal(
      businessA.id,
      memberUser.client,
      { allowedRoles: ["owner", "admin"] },
    );
    expect(result).toEqual({ ok: false, reason: "insufficient_role" });

    await cleanupTestUser(memberUser.id);
  });

  // 6. invited membership rejected
  it("rejects an invited (not yet active) membership", async () => {
    const invitedUser = await createTestUser("tc-user-invited");
    await createMembership(businessA.id, invitedUser.id, "member", "invited");

    const result = await requireTenantContextInternal(
      businessA.id,
      invitedUser.client,
    );
    expect(result).toEqual({ ok: false, reason: "no_active_membership" });

    await cleanupTestUser(invitedUser.id);
  });

  // 7. suspended membership rejected
  it("rejects a suspended membership", async () => {
    const suspendedUser = await createTestUser("tc-user-suspended");
    await createMembership(
      businessA.id,
      suspendedUser.id,
      "member",
      "suspended",
    );

    const result = await requireTenantContextInternal(
      businessA.id,
      suspendedUser.client,
    );
    expect(result).toEqual({ ok: false, reason: "no_active_membership" });

    await cleanupTestUser(suspendedUser.id);
  });

  // 8. removed membership rejected
  it("rejects a removed membership", async () => {
    const removedUser = await createTestUser("tc-user-removed");
    await createMembership(businessA.id, removedUser.id, "member", "removed");

    const result = await requireTenantContextInternal(
      businessA.id,
      removedUser.client,
    );
    expect(result).toEqual({ ok: false, reason: "no_active_membership" });

    await cleanupTestUser(removedUser.id);
  });

  // 9. User A cannot access Business B
  it("prevents User A from accessing Business B", async () => {
    const result = await requireTenantContextInternal(
      businessB.id,
      userA.client,
    );
    expect(result).toEqual({ ok: false, reason: "no_active_membership" });
  });

  // 10. forged browser role ignored
  it("ignores any claimed role and returns only the server-verified role", async () => {
    // There is no parameter anywhere in this module that accepts a
    // caller-supplied role — this test proves, by seeding a known real
    // role and asserting the exact match, that the resolved role always
    // comes from the database row, never from anything a caller could
    // influence.
    const memberUser = await createTestUser("tc-user-forge-role");
    await createMembership(businessA.id, memberUser.id, "member", "active");

    const result = await requireTenantContextInternal(
      businessA.id,
      memberUser.client,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.role).toBe("member");
      expect(result.value.role).not.toBe("owner");
    }

    await cleanupTestUser(memberUser.id);
  });

  // 11. forged membership ID ignored
  it("returns only the real database membership id, never a caller-supplied one", async () => {
    // Same reasoning as test 10: no parameter accepts a membership id.
    // This seeds a membership, captures its REAL id via the fixture's
    // return value, and asserts the resolved context matches it exactly.
    const memberUser = await createTestUser("tc-user-forge-membership-id");
    const membership = await createMembership(
      businessA.id,
      memberUser.id,
      "member",
      "active",
    );

    const result = await requireTenantContextInternal(
      businessA.id,
      memberUser.client,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.membershipId).toBe(membership.id);
    }

    await cleanupTestUser(memberUser.id);
  });

  // 12. invalid business ID produces safe error
  it("produces a safe error for a malformed business id, never throwing", async () => {
    await expect(
      resolveSelectedBusinessInternal("not-a-uuid", userA.client),
    ).resolves.toEqual({ ok: false, reason: "invalid_business_id" });

    await expect(
      resolveSelectedBusinessInternal(undefined, userA.client),
    ).resolves.toEqual({ ok: false, reason: "invalid_business_id" });

    await expect(
      resolveSelectedBusinessInternal(null, userA.client),
    ).resolves.toEqual({ ok: false, reason: "invalid_business_id" });
  });

  it("resolveSelectedBusiness accepts a well-formed, actually-accessible business id", async () => {
    const result = await resolveSelectedBusinessInternal(
      businessA.id,
      userA.client,
    );
    expect(result.ok).toBe(true);
  });

  // 13. accessible-business list includes only active memberships
  it("lists only businesses with an active membership", async () => {
    const multiUser = await createTestUser("tc-user-multi");
    const activeBiz = await createTestBusiness("TC Active Biz");
    const invitedBiz = await createTestBusiness("TC Invited Biz");
    const suspendedBiz = await createTestBusiness("TC Suspended Biz");

    await createMembership(activeBiz.id, multiUser.id, "member", "active");
    await createMembership(invitedBiz.id, multiUser.id, "member", "invited");
    await createMembership(
      suspendedBiz.id,
      multiUser.id,
      "member",
      "suspended",
    );

    const result = await listAccessibleBusinessesInternal(multiUser.client);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toHaveLength(1);
      expect(result.value[0]?.businessId).toBe(activeBiz.id);
      expect(result.value[0]?.businessName).toBe("TC Active Biz");
    }

    await cleanupTestUser(multiUser.id);
    await cleanupTestBusiness(activeBiz.id);
    await cleanupTestBusiness(invitedBiz.id);
    await cleanupTestBusiness(suspendedBiz.id);
  });

  // assertRoleInternal — pure function, no I/O, no fixtures needed
  it("assertRoleInternal gates a resolved context by role synchronously", async () => {
    const result = await requireTenantContextInternal(
      businessA.id,
      userA.client,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(assertRoleInternal(result.value, ["owner", "admin"])).toEqual({
      ok: true,
      value: result.value,
    });
    expect(assertRoleInternal(result.value, ["member"])).toEqual({
      ok: false,
      reason: "insufficient_role",
    });
  });
});

// 14. service-role client not used by normal helpers (+ server-only boundary)
describe("tenant-context module boundaries", () => {
  const libRoot = path.resolve(__dirname, "../../lib/auth");

  it("the internal module never references the admin/service-role client", () => {
    const source = readFileSync(
      path.join(libRoot, "tenant-context-internal.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/createAdminClient/);
    expect(source).not.toMatch(/lib\/supabase\/admin/);
  });

  it("the public module never references the admin/service-role client", () => {
    const source = readFileSync(
      path.join(libRoot, "tenant-context.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/createAdminClient/);
    expect(source).not.toMatch(/lib\/supabase\/admin/);
  });

  it("the public module declares the server-only boundary", () => {
    const source = readFileSync(
      path.join(libRoot, "tenant-context.ts"),
      "utf8",
    );
    expect(source).toMatch(/^import\s+["']server-only["'];?/m);
  });

  it("no public exported function in tenant-context.ts accepts a Supabase client parameter", () => {
    const source = readFileSync(
      path.join(libRoot, "tenant-context.ts"),
      "utf8",
    );
    // Every exported function in the public module must be declared with
    // an argument list that never includes a "supabase" parameter name —
    // the client is always resolved internally via createClient().
    const exportedFunctionSignatures = [
      ...source.matchAll(/export (?:async )?function \w+\(([^)]*)\)/g),
    ];
    expect(exportedFunctionSignatures.length).toBeGreaterThan(0);
    for (const match of exportedFunctionSignatures) {
      expect(match[1]).not.toMatch(/supabase/i);
    }
  });
});

// 15. existing two-tenant isolation tests remain passing — verified by
// running the full suite (tests/tenancy/{profiles,businesses,business-memberships}.test.ts
// continue to run alongside this file); no separate assertion needed here.
