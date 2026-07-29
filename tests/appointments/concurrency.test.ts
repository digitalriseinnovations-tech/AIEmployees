import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createTestBusiness,
  createAppointmentDomainSetup,
  cleanupTestBusiness,
  type TestBusiness,
} from "../setup/fixtures";

// Requires a real Supabase project. Admin-client only, no auth users
// created. This is the single most important test in T-005: it proves the
// exclusion constraint (docs/appointment-ai/05-AVAILABILITY-ENGINE.md)
// makes double-booking structurally impossible under GENUINE concurrency
// -- two truly separate database requests issued via Promise.all/
// allSettled on two independent Supabase client instances, never a
// sequential simulation.
describe("Appointment AI concurrency: exclusion constraint", () => {
  let business: TestBusiness;
  let resourceId: string;
  let serviceId: string;
  let locationId: string;

  beforeAll(async () => {
    business = await createTestBusiness("Concurrency Test Clinic");
    const setup = await createAppointmentDomainSetup(business.id);
    locationId = setup.location.id;
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
  });

  function baseAppointment(overrides: {
    starts_at: string;
    ends_at: string;
    status: string;
    held_until?: string;
  }) {
    return {
      business_id: business.id,
      location_id: locationId,
      resource_id: resourceId,
      service_id: serviceId,
      source_channel: "website",
      ...overrides,
    };
  }

  it("exactly one of two genuinely parallel holds on the SAME resource/time wins", async () => {
    // Two independent client instances so each insert is its own network
    // round trip / database connection, not a single client serializing
    // two calls behind the scenes.
    const clientOne = createAdminClient();
    const clientTwo = createAdminClient();

    const starts = "2026-09-01T09:00:00Z";
    const ends = "2026-09-01T09:30:00Z";

    const [resultOne, resultTwo] = await Promise.allSettled([
      clientOne
        .from("appointments")
        .insert(
          baseAppointment({
            starts_at: starts,
            ends_at: ends,
            status: "held",
            held_until: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
          }),
        )
        .select("id")
        .single(),
      clientTwo
        .from("appointments")
        .insert(
          baseAppointment({
            starts_at: starts,
            ends_at: ends,
            status: "held",
            held_until: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
          }),
        )
        .select("id")
        .single(),
    ]);

    const outcomes = [resultOne, resultTwo].map((r) => {
      if (r.status === "rejected") return { ok: false, error: r.reason };
      return { ok: r.value.error === null, error: r.value.error };
    });

    const succeeded = outcomes.filter((o) => o.ok);
    const failed = outcomes.filter((o) => !o.ok);

    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(1);
    // Postgres exclusion_violation SQLSTATE.
    expect(failed[0]?.error?.code).toBe("23P01");
  });

  it("two parallel holds on DIFFERENT (non-overlapping) times both succeed", async () => {
    const clientOne = createAdminClient();
    const clientTwo = createAdminClient();

    const [resultOne, resultTwo] = await Promise.allSettled([
      clientOne
        .from("appointments")
        .insert(
          baseAppointment({
            starts_at: "2026-09-02T09:00:00Z",
            ends_at: "2026-09-02T09:30:00Z",
            status: "held",
            held_until: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
          }),
        )
        .select("id")
        .single(),
      clientTwo
        .from("appointments")
        .insert(
          baseAppointment({
            starts_at: "2026-09-02T10:00:00Z",
            ends_at: "2026-09-02T10:30:00Z",
            status: "held",
            held_until: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
          }),
        )
        .select("id")
        .single(),
    ]);

    expect(resultOne.status).toBe("fulfilled");
    expect(resultTwo.status).toBe("fulfilled");
    if (resultOne.status === "fulfilled") expect(resultOne.value.error).toBeNull();
    if (resultTwo.status === "fulfilled") expect(resultTwo.value.error).toBeNull();
  });

  it("a 'draft' row does not block a 'held' row on the same resource/time (draft is not an occupying status)", async () => {
    const admin = createAdminClient();
    const starts = "2026-09-03T09:00:00Z";
    const ends = "2026-09-03T09:30:00Z";

    const draftResult = await admin
      .from("appointments")
      .insert(baseAppointment({ starts_at: starts, ends_at: ends, status: "draft" }));
    expect(draftResult.error).toBeNull();

    const heldResult = await admin.from("appointments").insert(
      baseAppointment({
        starts_at: starts,
        ends_at: ends,
        status: "held",
        held_until: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
      }),
    );
    expect(heldResult.error).toBeNull();
  });

  it("a 'cancelled' row does not block a new 'held' row on the same resource/time (terminal states do not occupy)", async () => {
    const admin = createAdminClient();
    const starts = "2026-09-04T09:00:00Z";
    const ends = "2026-09-04T09:30:00Z";

    const cancelledResult = await admin
      .from("appointments")
      .insert(baseAppointment({ starts_at: starts, ends_at: ends, status: "cancelled" }));
    expect(cancelledResult.error).toBeNull();

    const heldResult = await admin.from("appointments").insert(
      baseAppointment({
        starts_at: starts,
        ends_at: ends,
        status: "held",
        held_until: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
      }),
    );
    expect(heldResult.error).toBeNull();
  });

  it("'reschedule_requested' DOES block a new hold on the same resource/time (still-valid original time, not yet released)", async () => {
    const admin = createAdminClient();
    const starts = "2026-09-05T09:00:00Z";
    const ends = "2026-09-05T09:30:00Z";

    const rescheduleResult = await admin
      .from("appointments")
      .insert(baseAppointment({ starts_at: starts, ends_at: ends, status: "reschedule_requested" }));
    expect(rescheduleResult.error).toBeNull();

    const heldResult = await admin.from("appointments").insert(
      baseAppointment({
        starts_at: starts,
        ends_at: ends,
        status: "held",
        held_until: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
      }),
    );
    expect(heldResult.error).not.toBeNull();
    expect(heldResult.error?.code).toBe("23P01");
  });

  it("an expired hold (held_until in the past) does not block a new hold, with no cron job involved", async () => {
    const admin = createAdminClient();
    const starts = "2026-09-06T09:00:00Z";
    const ends = "2026-09-06T09:30:00Z";

    // Insert a hold that is already stale the moment it's created.
    const staleResult = await admin.from("appointments").insert(
      baseAppointment({
        starts_at: starts,
        ends_at: ends,
        status: "held",
        held_until: new Date(Date.now() - 5 * 60 * 1000).toISOString(), // 5 min in the past
      }),
    );
    expect(staleResult.error).toBeNull();

    // A second, genuinely new hold attempt on the same resource/time. The
    // expire_stale_holds_for_resource trigger must flip the stale row to
    // 'expired' BEFORE this row's exclusion constraint is checked -- no
    // scheduled sweep job exists or is required.
    const newHoldResult = await admin
      .from("appointments")
      .insert(
        baseAppointment({
          starts_at: starts,
          ends_at: ends,
          status: "held",
          held_until: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
        }),
      )
      .select("id")
      .single();
    expect(newHoldResult.error).toBeNull();

    // Confirm the stale row was actually flipped to 'expired', not just
    // silently ignored.
    const { data: allForSlot } = await admin
      .from("appointments")
      .select("id, status, held_until")
      .eq("resource_id", resourceId)
      .eq("starts_at", starts);
    const staleRow = allForSlot?.find((r) => r.id !== newHoldResult.data?.id);
    expect(staleRow?.status).toBe("expired");
    expect(staleRow?.held_until).toBeNull();
  });
});
