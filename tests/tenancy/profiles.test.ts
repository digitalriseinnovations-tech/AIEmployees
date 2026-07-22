import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createTestUser, cleanupTestUser, type TestUser } from "../setup/fixtures";

// Requires a real Supabase project — see
// docs/implementation/T-001-IMPLEMENTATION-REPORT.md for the exact command.
describe("profiles RLS", () => {
  let userA: TestUser;
  let userB: TestUser;

  beforeAll(async () => {
    userA = await createTestUser("user-a-profile");
    userB = await createTestUser("user-b-profile");
  });

  afterAll(async () => {
    await cleanupTestUser(userA.id);
    await cleanupTestUser(userB.id);
  });

  it("a user can read their own profile", async () => {
    const { data } = await userA.client.from("profiles").select("*").eq("id", userA.id);
    expect(data).toHaveLength(1);
  });

  it("a user can update their own permitted profile data", async () => {
    const { error } = await userA.client
      .from("profiles")
      .update({ full_name: "Test User A" })
      .eq("id", userA.id);
    expect(error).toBeNull();

    const { data } = await userA.client
      .from("profiles")
      .select("full_name")
      .eq("id", userA.id)
      .single();
    expect(data?.full_name).toBe("Test User A");
  });

  it("a user cannot read another user's profile", async () => {
    const { data } = await userB.client.from("profiles").select("*").eq("id", userA.id);
    expect(data).toEqual([]);
  });

  it("a user cannot update another user's profile", async () => {
    const { data } = await userB.client
      .from("profiles")
      .update({ full_name: "Hacked" })
      .eq("id", userA.id)
      .select();
    // RLS filters the row out of the update's matched set entirely, so
    // zero rows are affected rather than the update erroring.
    expect(data).toEqual([]);
  });
});
