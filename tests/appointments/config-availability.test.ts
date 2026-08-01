import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { addAvailabilityRuleInternal, removeAvailabilityRuleInternal } from "@/lib/appointments/actions/availability-internal";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createTestLocation,
  createTestResource,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

describe("addAvailabilityRuleInternal / removeAvailabilityRuleInternal", () => {
  let ownerA: TestUser;
  let memberA: TestUser;
  let ownerB: TestUser;
  let businessA: TestBusiness;
  let businessB: TestBusiness;
  let resourceIdA: string;

  beforeAll(async () => {
    ownerA = await createTestUser("owner-a-config-availability");
    memberA = await createTestUser("member-a-config-availability");
    ownerB = await createTestUser("owner-b-config-availability");
    businessA = await createTestBusiness("Config Availability Business A");
    businessB = await createTestBusiness("Config Availability Business B");
    await createMembership(businessA.id, ownerA.id, "owner", "active");
    await createMembership(businessA.id, memberA.id, "member", "active");
    await createMembership(businessB.id, ownerB.id, "owner", "active");

    const location = await createTestLocation(businessA.id);
    const resource = await createTestResource(businessA.id, location.id);
    resourceIdA = resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(ownerA.id);
    await cleanupTestUser(memberA.id);
    await cleanupTestUser(ownerB.id);
  });

  it("adds a valid weekly range and it persists after re-fetching", async () => {
    const result = await addAvailabilityRuleInternal(ownerA.client, businessA.id, {
      resourceId: resourceIdA,
      dayOfWeek: 1,
      startTime: "09:00",
      endTime: "12:00",
    });
    expect(result.ok).toBe(true);

    const { data } = await ownerA.client
      .from("availability_rules")
      .select("start_time, end_time")
      .eq("resource_id", resourceIdA)
      .eq("day_of_week", 1)
      .single();
    expect(data?.start_time.slice(0, 5)).toBe("09:00");
    expect(data?.end_time.slice(0, 5)).toBe("12:00");
  });

  it("allows a second, NON-overlapping range on the same day (a split shift)", async () => {
    const result = await addAvailabilityRuleInternal(ownerA.client, businessA.id, {
      resourceId: resourceIdA,
      dayOfWeek: 1,
      startTime: "14:00",
      endTime: "17:00",
    });
    expect(result.ok).toBe(true);

    const { data } = await ownerA.client
      .from("availability_rules")
      .select("id")
      .eq("resource_id", resourceIdA)
      .eq("day_of_week", 1);
    expect(data).toHaveLength(2);
  });

  it("rejects a range that overlaps an existing range on the same day", async () => {
    const result = await addAvailabilityRuleInternal(ownerA.client, businessA.id, {
      resourceId: resourceIdA,
      dayOfWeek: 1,
      startTime: "11:00",
      endTime: "13:00", // overlaps the 09:00-12:00 range
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("overlapping_range");
  });

  it("rejects an exact duplicate range", async () => {
    const result = await addAvailabilityRuleInternal(ownerA.client, businessA.id, {
      resourceId: resourceIdA,
      dayOfWeek: 1,
      startTime: "09:00",
      endTime: "12:00",
    });
    expect(result.ok).toBe(false);
    // A duplicate is a subset of "overlapping" at the application layer
    // (it overlaps itself), so it's caught there before ever reaching the
    // database's own unique-constraint backstop.
    if (!result.ok) expect(result.reason).toBe("overlapping_range");
  });

  it("rejects end time not later than start time (overnight/zero-length range)", async () => {
    const result = await addAvailabilityRuleInternal(ownerA.client, businessA.id, {
      resourceId: resourceIdA,
      dayOfWeek: 2,
      startTime: "17:00",
      endTime: "09:00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("rejects an unknown resource", async () => {
    const result = await addAvailabilityRuleInternal(ownerA.client, businessA.id, {
      resourceId: crypto.randomUUID(),
      dayOfWeek: 3,
      startTime: "09:00",
      endTime: "10:00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("unknown_resource");
  });

  it("a member cannot add an availability range", async () => {
    const result = await addAvailabilityRuleInternal(memberA.client, businessA.id, {
      resourceId: resourceIdA,
      dayOfWeek: 4,
      startTime: "09:00",
      endTime: "10:00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
  });

  it("an owner of a different business cannot target business A's resource", async () => {
    const result = await addAvailabilityRuleInternal(ownerB.client, businessB.id, {
      resourceId: resourceIdA,
      dayOfWeek: 5,
      startTime: "09:00",
      endTime: "10:00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("unknown_resource");
  });

  it("removes a range, and it no longer appears after re-fetching", async () => {
    const { data: rule } = await ownerA.client
      .from("availability_rules")
      .select("id")
      .eq("resource_id", resourceIdA)
      .eq("day_of_week", 1)
      .eq("start_time", "14:00:00")
      .single();

    const result = await removeAvailabilityRuleInternal(ownerA.client, businessA.id, rule!.id);
    expect(result.ok).toBe(true);

    const { data: afterRemoval } = await ownerA.client.from("availability_rules").select("id").eq("id", rule!.id).maybeSingle();
    expect(afterRemoval).toBeNull();
  });

  it("a member cannot remove an availability range", async () => {
    const { data: rule } = await ownerA.client
      .from("availability_rules")
      .select("id")
      .eq("resource_id", resourceIdA)
      .eq("day_of_week", 1)
      .single();

    const result = await removeAvailabilityRuleInternal(memberA.client, businessA.id, rule!.id);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");

    const { data: stillThere } = await ownerA.client.from("availability_rules").select("id").eq("id", rule!.id).maybeSingle();
    expect(stillThere).not.toBeNull();
  });
});
