import { describe, expect, it, beforeAll, afterAll } from "vitest";
import {
  upsertResourceInternal,
  setResourceActiveInternal,
  setResourceServiceCapabilityInternal,
  listLinkableMembersInternal,
} from "@/lib/appointments/actions/resources-internal";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createTestLocation,
  createTestService,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

describe("upsertResourceInternal / setResourceActiveInternal / setResourceServiceCapabilityInternal", () => {
  let ownerA: TestUser;
  let memberA: TestUser;
  let ownerB: TestUser;
  let businessA: TestBusiness;
  let businessB: TestBusiness;
  let serviceIdA: string;

  beforeAll(async () => {
    ownerA = await createTestUser("owner-a-config-resources");
    memberA = await createTestUser("member-a-config-resources");
    ownerB = await createTestUser("owner-b-config-resources");
    businessA = await createTestBusiness("Config Resources Business A");
    businessB = await createTestBusiness("Config Resources Business B");
    await createMembership(businessA.id, ownerA.id, "owner", "active");
    await createMembership(businessA.id, memberA.id, "member", "active");
    await createMembership(businessB.id, ownerB.id, "owner", "active");

    const location = await createTestLocation(businessA.id);
    const service = await createTestService(businessA.id, location.id);
    serviceIdA = service.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(ownerA.id);
    await cleanupTestUser(memberA.id);
    await cleanupTestUser(ownerB.id);
  });

  it("creates a resource and it persists after re-fetching", async () => {
    const result = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Dr. Smith",
      resourceType: "person",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.resourceId).toBeDefined();

    const { data } = await ownerA.client.from("resources").select("name, resource_type").eq("id", result.resourceId!).single();
    expect(data).toMatchObject({ name: "Dr. Smith", resource_type: "person" });
  });

  it("rejects an invalid resource type", async () => {
    const result = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Bad Type",
      resourceType: "robot",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("a member cannot create a resource", async () => {
    const result = await upsertResourceInternal(memberA.client, businessA.id, {
      name: "Member Attempt",
      resourceType: "person",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
  });

  it("connects a resource to a service via the capability mapping, and it persists", async () => {
    const created = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Dr. Capability",
      resourceType: "person",
    });
    if (!created.ok) throw new Error("setup failed");
    const resourceId = created.resourceId!;

    const linkResult = await setResourceServiceCapabilityInternal(ownerA.client, businessA.id, resourceId, serviceIdA, true);
    expect(linkResult.ok).toBe(true);

    const { data: mapping } = await ownerA.client
      .from("resource_services")
      .select("id")
      .eq("resource_id", resourceId)
      .eq("service_id", serviceIdA)
      .maybeSingle();
    expect(mapping).not.toBeNull();

    const unlinkResult = await setResourceServiceCapabilityInternal(ownerA.client, businessA.id, resourceId, serviceIdA, false);
    expect(unlinkResult.ok).toBe(true);

    const { data: afterUnlink } = await ownerA.client
      .from("resource_services")
      .select("id")
      .eq("resource_id", resourceId)
      .eq("service_id", serviceIdA)
      .maybeSingle();
    expect(afterUnlink).toBeNull();
  });

  it("rejects connecting a resource from business A to a service from business B (cross-business capability mapping)", async () => {
    const resourceResult = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Dr. Cross",
      resourceType: "person",
    });
    if (!resourceResult.ok) throw new Error("setup failed");

    const locationB = await createTestLocation(businessB.id);
    const serviceB = await createTestService(businessB.id, locationB.id);

    // ownerA acting on their OWN business (A) but pointing serviceId at B's
    // service -- the internal cross-check (both sides re-verified against
    // businessId) must reject this, not just rely on the DB's own
    // composite FK to eventually error.
    const result = await setResourceServiceCapabilityInternal(
      ownerA.client,
      businessA.id,
      resourceResult.resourceId!,
      serviceB.id,
      true,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("a member cannot change a capability mapping", async () => {
    const created = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Dr. MemberTest",
      resourceType: "person",
    });
    if (!created.ok) throw new Error("setup failed");

    const result = await setResourceServiceCapabilityInternal(
      memberA.client,
      businessA.id,
      created.resourceId!,
      serviceIdA,
      true,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_permitted");
  });

  it("deactivates and reactivates a resource", async () => {
    const created = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Dr. Toggle",
      resourceType: "person",
    });
    if (!created.ok) throw new Error("setup failed");
    const resourceId = created.resourceId!;

    await setResourceActiveInternal(ownerA.client, businessA.id, resourceId, false);
    const { data: afterDeactivate } = await ownerA.client.from("resources").select("is_active").eq("id", resourceId).single();
    expect(afterDeactivate?.is_active).toBe(false);

    await setResourceActiveInternal(ownerA.client, businessA.id, resourceId, true);
    const { data: afterReactivate } = await ownerA.client.from("resources").select("is_active").eq("id", resourceId).single();
    expect(afterReactivate?.is_active).toBe(true);
  });

  it("an owner of a different business cannot deactivate business A's resource by targeting its row id", async () => {
    const created = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Dr. Protected",
      resourceType: "person",
    });
    if (!created.ok) throw new Error("setup failed");

    await setResourceActiveInternal(ownerB.client, businessB.id, created.resourceId!, false);

    const { data } = await ownerA.client.from("resources").select("is_active").eq("id", created.resourceId!).single();
    expect(data?.is_active).toBe(true);
  });
});

// T-010: practitioner account linking -- resources.linked_user_id (T-008)
// finally gets a real write path and a real picker.
describe("resource<->team member linking (T-010)", () => {
  let ownerA: TestUser;
  let memberA: TestUser;
  let ownerB: TestUser;
  let businessA: TestBusiness;
  let businessB: TestBusiness;

  beforeAll(async () => {
    ownerA = await createTestUser("owner-a-linking");
    memberA = await createTestUser("member-a-linking");
    ownerB = await createTestUser("owner-b-linking");
    businessA = await createTestBusiness("Linking Business A");
    businessB = await createTestBusiness("Linking Business B");
    await createMembership(businessA.id, ownerA.id, "owner", "active");
    await createMembership(businessA.id, memberA.id, "member", "active");
    await createMembership(businessB.id, ownerB.id, "owner", "active");
    // upsertResourceInternal requires an active location to create a new
    // resource (see resources-internal.ts) -- unrelated to linking itself,
    // but required setup for this describe block's "create with linkedUserId" tests.
    await createTestLocation(businessA.id);
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(ownerA.id);
    await cleanupTestUser(memberA.id);
    await cleanupTestUser(ownerB.id);
  });

  it("listLinkableMembersInternal returns active teammates for an owner/admin caller", async () => {
    const members = await listLinkableMembersInternal(ownerA.client, businessA.id);
    expect(members.map((m) => m.userId)).toEqual(expect.arrayContaining([ownerA.id, memberA.id]));
  });

  it("listLinkableMembersInternal never returns another business's members", async () => {
    const members = await listLinkableMembersInternal(ownerA.client, businessA.id);
    expect(members.map((m) => m.userId)).not.toContain(ownerB.id);
  });

  it("listLinkableMembersInternal returns an empty list for a non-owner/admin caller (fail-safe, not an error)", async () => {
    const members = await listLinkableMembersInternal(memberA.client, businessA.id);
    expect(members).toEqual([]);
  });

  it("upsertResourceInternal links a resource to a real active member of the same business", async () => {
    const created = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Dr. Linked",
      resourceType: "person",
      linkedUserId: memberA.id,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const { data } = await ownerA.client.from("resources").select("linked_user_id").eq("id", created.resourceId!).single();
    expect(data?.linked_user_id).toBe(memberA.id);
  });

  it("upsertResourceInternal rejects a linkedUserId that is not an active member of this business (cross-tenant)", async () => {
    const result = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Dr. Cross Tenant",
      resourceType: "person",
      linkedUserId: ownerB.id,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_input");
  });

  it("an empty linkedUserId clears an existing link", async () => {
    const created = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Dr. Unlink Me",
      resourceType: "person",
      linkedUserId: memberA.id,
    });
    if (!created.ok) throw new Error("setup failed");

    const updated = await upsertResourceInternal(ownerA.client, businessA.id, {
      resourceId: created.resourceId,
      name: "Dr. Unlink Me",
      resourceType: "person",
      linkedUserId: "",
    });
    expect(updated.ok).toBe(true);

    const { data } = await ownerA.client.from("resources").select("linked_user_id").eq("id", created.resourceId!).single();
    expect(data?.linked_user_id).toBeNull();
  });
});
