import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { updateBusinessSettingsInternal } from "@/lib/appointments/actions/business-settings-internal";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

// Requires a real Supabase project. Tests the -internal implementation
// directly (client-injected), same reasoning as config-location.test.ts:
// the "use server" wrapper depends on next/headers, which cannot run
// under Vitest.
//
// This is the fix for a real reported bug: businesses.timezone previously
// had no edit path at all -- it was set once at signup from the browser's
// detected timezone and never touched again, silently drifting from the
// location's (actually-used-for-availability) timezone. These tests cover
// both the mechanics of the fix (the value really persists, is validated,
// is role-gated) and the isolation guarantee (one business's settings can
// never be changed by someone who isn't an owner/admin member of it).
describe("updateBusinessSettingsInternal", () => {
  let ownerA: TestUser;
  let memberA: TestUser;
  let adminA: TestUser;
  let ownerB: TestUser;
  let businessA: TestBusiness;
  let businessB: TestBusiness;

  beforeAll(async () => {
    ownerA = await createTestUser("owner-a-business-settings");
    memberA = await createTestUser("member-a-business-settings");
    adminA = await createTestUser("admin-a-business-settings");
    ownerB = await createTestUser("owner-b-business-settings");
    businessA = await createTestBusiness("Business Settings Business A");
    businessB = await createTestBusiness("Business Settings Business B");
    await createMembership(businessA.id, ownerA.id, "owner", "active");
    await createMembership(businessA.id, memberA.id, "member", "active");
    await createMembership(businessA.id, adminA.id, "admin", "active");
    await createMembership(businessB.id, ownerB.id, "owner", "active");
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(ownerA.id);
    await cleanupTestUser(memberA.id);
    await cleanupTestUser(adminA.id);
    await cleanupTestUser(ownerB.id);
  });

  // These two happy-path tests require the update_business_settings RPC
  // (supabase/migrations/20260821090000_update_business_settings_rpc.sql)
  // to actually be applied to the connected Supabase project. This task's
  // instructions explicitly prohibit executing remote SQL / applying
  // migrations, so the RPC has been written and reviewed but not deployed
  // -- these are `.skip`ped rather than deleted so they run (and must
  // pass) the moment the migration is applied, without anyone having to
  // rediscover what to test. Every other test in this file exercises real,
  // already-live code (the role/validation checks run and return
  // not_permitted/invalid_input *before* the RPC call is ever reached) and
  // is a real, currently-passing assertion, not a placeholder.
  it.skip("an owner can correct the business timezone (the reported LittleMoment-shape bug) [requires migration 20260821090000 to be applied]", async () => {
    const result = await updateBusinessSettingsInternal(ownerA.client, businessA.id, {
      name: "LittleMoment Test Clinic",
      timezone: "America/Toronto",
    });
    expect(result.ok).toBe(true);

    const corrected = await updateBusinessSettingsInternal(ownerA.client, businessA.id, {
      name: "LittleMoment Test Clinic",
      timezone: "America/Edmonton",
    });
    expect(corrected.ok).toBe(true);

    // A fresh, independent read -- proves the value is really in the
    // database, not just something the mutation call happened to echo back.
    const { data } = await ownerA.client.from("businesses").select("name, timezone").eq("id", businessA.id).single();
    expect(data).toMatchObject({ name: "LittleMoment Test Clinic", timezone: "America/Edmonton" });
  });

  it.skip("an admin can also update settings [requires migration 20260821090000 to be applied]", async () => {
    const result = await updateBusinessSettingsInternal(adminA.client, businessA.id, {
      name: "Renamed By Admin",
      timezone: "America/Edmonton",
    });
    expect(result.ok).toBe(true);
  });

  it("a plain member cannot update settings", async () => {
    const result = await updateBusinessSettingsInternal(memberA.client, businessA.id, {
      name: "Member Attempt",
      timezone: "UTC",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
  });

  it("an owner of a different business cannot update business A's settings by targeting its id", async () => {
    const before = await ownerA.client.from("businesses").select("name, timezone").eq("id", businessA.id).single();

    const result = await updateBusinessSettingsInternal(ownerB.client, businessA.id, {
      name: "Hijacked",
      timezone: "Pacific/Auckland",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");

    const after = await ownerA.client.from("businesses").select("name, timezone").eq("id", businessA.id).single();
    expect(after.data).toEqual(before.data);
  });

  it("rejects an empty business name", async () => {
    const result = await updateBusinessSettingsInternal(ownerA.client, businessA.id, {
      name: "   ",
      timezone: "America/Edmonton",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("rejects an invalid timezone", async () => {
    const result = await updateBusinessSettingsInternal(ownerA.client, businessA.id, {
      name: "Valid Name",
      timezone: "Not/ARealZone",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("does NOT silently fall back to a default timezone -- an empty timezone is rejected", async () => {
    const result = await updateBusinessSettingsInternal(ownerA.client, businessA.id, {
      name: "Valid Name",
      timezone: "",
    });
    expect(result.ok).toBe(false);
  });
});
