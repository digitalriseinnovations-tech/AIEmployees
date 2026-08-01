import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { upsertServiceInternal, setServiceActiveInternal } from "@/lib/appointments/actions/services-internal";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createTestLocation,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

describe("upsertServiceInternal / setServiceActiveInternal", () => {
  let ownerA: TestUser;
  let memberA: TestUser;
  let ownerB: TestUser;
  let businessA: TestBusiness;
  let businessB: TestBusiness;

  beforeAll(async () => {
    ownerA = await createTestUser("owner-a-config-services");
    memberA = await createTestUser("member-a-config-services");
    ownerB = await createTestUser("owner-b-config-services");
    businessA = await createTestBusiness("Config Services Business A");
    businessB = await createTestBusiness("Config Services Business B");
    await createMembership(businessA.id, ownerA.id, "owner", "active");
    await createMembership(businessA.id, memberA.id, "member", "active");
    await createMembership(businessB.id, ownerB.id, "owner", "active");
    await createTestLocation(businessA.id);
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(ownerA.id);
    await cleanupTestUser(memberA.id);
    await cleanupTestUser(ownerB.id);
  });

  it("creates a service and it persists after re-fetching", async () => {
    const result = await upsertServiceInternal(ownerA.client, businessA.id, {
      name: "Initial Consultation",
      durationMinutes: "45",
      bufferBeforeMinutes: "0",
      bufferAfterMinutes: "10",
    });
    expect(result.ok).toBe(true);

    const { data } = await ownerA.client
      .from("services")
      .select("name, duration_minutes, buffer_after_minutes")
      .eq("business_id", businessA.id)
      .single();
    expect(data).toMatchObject({ name: "Initial Consultation", duration_minutes: 45, buffer_after_minutes: 10 });
  });

  it("fails to create a service with no location configured yet", async () => {
    const noLocationBusiness = await createTestBusiness("No Location Yet");
    // ownerA needs real membership here so the authz check passes and the
    // no_location path (not the not_permitted path) is actually reached.
    await createMembership(noLocationBusiness.id, ownerA.id, "owner", "active");

    const result = await upsertServiceInternal(ownerA.client, noLocationBusiness.id, {
      name: "Should Not Save",
      durationMinutes: "30",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("no_location");

    await cleanupTestBusiness(noLocationBusiness.id);
  });

  it("rejects a non-positive duration", async () => {
    const result = await upsertServiceInternal(ownerA.client, businessA.id, {
      name: "Bad Duration",
      durationMinutes: "0",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("rejects a negative buffer", async () => {
    const result = await upsertServiceInternal(ownerA.client, businessA.id, {
      name: "Bad Buffer",
      durationMinutes: "30",
      bufferBeforeMinutes: "-5",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("rejects an empty name", async () => {
    const result = await upsertServiceInternal(ownerA.client, businessA.id, {
      name: "   ",
      durationMinutes: "30",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("a member cannot create a service", async () => {
    const result = await upsertServiceInternal(memberA.client, businessA.id, {
      name: "Member Attempt",
      durationMinutes: "30",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
  });

  it("deactivates and reactivates a service, persisting each time", async () => {
    const { data: service } = await ownerA.client
      .from("services")
      .select("id")
      .eq("business_id", businessA.id)
      .limit(1)
      .single();

    const deactivate = await setServiceActiveInternal(ownerA.client, businessA.id, service!.id, false);
    expect(deactivate.ok).toBe(true);
    const { data: afterDeactivate } = await ownerA.client.from("services").select("is_active").eq("id", service!.id).single();
    expect(afterDeactivate?.is_active).toBe(false);

    const reactivate = await setServiceActiveInternal(ownerA.client, businessA.id, service!.id, true);
    expect(reactivate.ok).toBe(true);
    const { data: afterReactivate } = await ownerA.client.from("services").select("is_active").eq("id", service!.id).single();
    expect(afterReactivate?.is_active).toBe(true);
  });

  it("a member cannot deactivate a service", async () => {
    const { data: service } = await ownerA.client
      .from("services")
      .select("id, is_active")
      .eq("business_id", businessA.id)
      .limit(1)
      .single();

    const result = await setServiceActiveInternal(memberA.client, businessA.id, service!.id, false);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
  });

  it("an owner of a different business cannot deactivate business A's service by targeting its row id", async () => {
    const { data: service } = await ownerA.client
      .from("services")
      .select("id, is_active")
      .eq("business_id", businessA.id)
      .limit(1)
      .single();

    await setServiceActiveInternal(ownerB.client, businessB.id, service!.id, false);

    const { data: stillActive } = await ownerA.client.from("services").select("is_active").eq("id", service!.id).single();
    expect(stillActive?.is_active).toBe(service!.is_active);
  });
});
