import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { upsertLocationInternal } from "@/lib/appointments/actions/location-internal";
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
// directly (client-injected), same reasoning as
// lib/auth/tenant-context-internal.ts: the "use server" wrapper depends
// on next/headers, which cannot run under Vitest.
describe("upsertLocationInternal", () => {
  let ownerA: TestUser;
  let memberA: TestUser;
  let ownerB: TestUser;
  let businessA: TestBusiness;
  let businessB: TestBusiness;

  beforeAll(async () => {
    ownerA = await createTestUser("owner-a-config-location");
    memberA = await createTestUser("member-a-config-location");
    ownerB = await createTestUser("owner-b-config-location");
    businessA = await createTestBusiness("Config Location Business A");
    businessB = await createTestBusiness("Config Location Business B");
    await createMembership(businessA.id, ownerA.id, "owner", "active");
    await createMembership(businessA.id, memberA.id, "member", "active");
    await createMembership(businessB.id, ownerB.id, "owner", "active");
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(ownerA.id);
    await cleanupTestUser(memberA.id);
    await cleanupTestUser(ownerB.id);
  });

  it("creates a location for the resolved business", async () => {
    const result = await upsertLocationInternal(ownerA.client, businessA.id, {
      name: "Main Clinic",
      timezone: "America/Toronto",
    });
    expect(result.ok).toBe(true);

    const { data } = await ownerA.client.from("locations").select("name, timezone").eq("business_id", businessA.id).single();
    expect(data).toMatchObject({ name: "Main Clinic", timezone: "America/Toronto" });
  });

  it("omitting locationId when one already exists updates it rather than creating a duplicate (enforces the one-location MVP invariant server-side)", async () => {
    const result = await upsertLocationInternal(ownerA.client, businessA.id, {
      name: "Main Clinic Renamed",
      timezone: "America/Toronto",
    });
    expect(result.ok).toBe(true);

    const { data, error } = await ownerA.client
      .from("locations")
      .select("id, name")
      .eq("business_id", businessA.id)
      .single(); // .single() itself fails if more than one row matches
    expect(error).toBeNull();
    expect(data?.name).toBe("Main Clinic Renamed");
  });

  it("persists after re-fetching (not just returned in-memory)", async () => {
    const { data: existing } = await ownerA.client
      .from("locations")
      .select("id")
      .eq("business_id", businessA.id)
      .single();

    await upsertLocationInternal(ownerA.client, businessA.id, {
      locationId: existing!.id,
      name: "Main Clinic Renamed Again",
      timezone: "America/Toronto",
    });

    // A fresh, independent read -- proves the value is really in the
    // database, not just something the mutation call happened to echo back.
    const { data } = await ownerA.client.from("locations").select("name").eq("business_id", businessA.id).single();
    expect(data?.name).toBe("Main Clinic Renamed Again");
  });

  it("rejects an empty name", async () => {
    const result = await upsertLocationInternal(ownerA.client, businessA.id, {
      name: "   ",
      timezone: "America/Toronto",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("rejects an invalid timezone", async () => {
    const result = await upsertLocationInternal(ownerA.client, businessA.id, {
      name: "Main Clinic",
      timezone: "Not/ARealZone",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("does NOT silently fall back to the browser/server timezone -- an empty timezone is rejected, not defaulted", async () => {
    const result = await upsertLocationInternal(ownerA.client, businessA.id, {
      name: "Main Clinic",
      timezone: "",
    });
    expect(result.ok).toBe(false);
  });

  it("a member cannot create or edit the location", async () => {
    const result = await upsertLocationInternal(memberA.client, businessA.id, {
      name: "Member Attempt",
      timezone: "UTC",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
  });

  it("an owner of a different business cannot mutate business A's location by targeting its row id", async () => {
    const { data: locationA } = await ownerA.client
      .from("locations")
      .select("id, name")
      .eq("business_id", businessA.id)
      .single();

    // ownerB is authenticated and IS an owner -- just not of businessA.
    // businessId passed here is ownerB's own resolved business (B), while
    // locationId targets A's row -- exactly the "client-supplied id
    // targeting another tenant" attack shape.
    const result = await upsertLocationInternal(ownerB.client, businessB.id, {
      locationId: locationA!.id,
      name: "Hijacked",
      timezone: "UTC",
    });

    // The update's .eq("business_id", businessB.id) filter means this
    // either matches zero rows (silently a no-op, since locationA belongs
    // to business A, not B) or genuinely creates nothing -- either way,
    // business A's row must be completely untouched.
    expect(result.ok).toBe(true); // the internal function doesn't distinguish "matched zero rows" from success

    const { data: stillA } = await ownerA.client.from("locations").select("name").eq("id", locationA!.id).single();
    expect(stillA?.name).toBe(locationA!.name);
  });
});
