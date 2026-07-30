import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { holdAppointmentSlot } from "@/lib/appointments/booking";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createBookableAppointmentDomainSetup,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

// Requires a real Supabase project. Final pre-commit stress verification
// for T-006: N genuinely concurrent hold_appointment_slot calls against the
// exact same resource/time, fired via Promise.allSettled (never
// sequential/simulated). All N requests are issued through the SAME
// authenticated client -- this is still genuine request-level concurrency
// (each .rpc() call is its own independent network round trip/database
// transaction; the exclusion constraint is resource/time-scoped, not
// identity-scoped, so a single caller identity does not weaken the test)
// and avoids creating 20 real Supabase Auth users under this project's
// documented rate-limit discipline.
describe("Booking stress test: N concurrent holds on one slot", () => {
  let owner: TestUser;
  let business: TestBusiness;
  let serviceId: string;
  let resourceId: string;

  const CONCURRENCY = 20;

  beforeAll(async () => {
    owner = await createTestUser("owner-stress");
    business = await createTestBusiness("Stress Test Clinic");
    await createMembership(business.id, owner.id, "owner", "active");
    const setup = await createBookableAppointmentDomainSetup(business.id);
    serviceId = setup.service.id;
    resourceId = setup.resource.id;
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestUser(owner.id);
  });

  it(`fires ${CONCURRENCY} simultaneous hold requests at the identical resource/time: exactly 1 success, the rest slot_conflict, no duplicate bookings, no unexpected exceptions, no deadlocks`, async () => {
    const startsAt = "2026-11-02T09:00:00Z";

    const startedAt = Date.now();
    const settled = await Promise.allSettled(
      Array.from({ length: CONCURRENCY }, () =>
        holdAppointmentSlot(owner.client, { businessId: business.id, serviceId, resourceId, startsAt }),
      ),
    );
    const executionTimeMs = Date.now() - startedAt;

    const rejected = settled.filter((s) => s.status === "rejected");
    const resolved = settled
      .filter((s): s is PromiseFulfilledResult<Awaited<ReturnType<typeof holdAppointmentSlot>>> => s.status === "fulfilled")
      .map((s) => s.value);

    const successes = resolved.filter((r) => r.ok);
    const conflicts = resolved.filter((r) => !r.ok && r.reason === "slot_conflict");
    const otherFailures = resolved.filter((r) => !r.ok && r.reason !== "slot_conflict");

    const admin = createAdminClient();
    const { data: appointmentsForSlot } = await admin
      .from("appointments")
      .select("id, status")
      .eq("resource_id", resourceId)
      .eq("starts_at", startsAt);

    const { data: auditRows } = await admin
      .from("audit_events")
      .select("id")
      .eq("business_id", business.id)
      .eq("event_type", "appointment.held");

    console.log(
      JSON.stringify({
        totalRequests: CONCURRENCY,
        successes: successes.length,
        conflicts: conflicts.length,
        otherFailures: otherFailures.length,
        rejectedPromises: rejected.length,
        executionTimeMs,
        finalAppointmentCountForSlot: appointmentsForSlot?.length ?? 0,
        finalAuditEventCount: auditRows?.length ?? 0,
      }),
    );

    // No unexpected exceptions: every request resolved (holdAppointmentSlot
    // never throws -- a network-level failure would show up here as a
    // rejection, which is exactly what this asserts against).
    expect(rejected).toHaveLength(0);

    // Exactly the documented outcome shape.
    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(CONCURRENCY - 1);
    expect(otherFailures).toHaveLength(0);

    // No duplicate bookings: exactly one appointments row exists for this
    // resource/time, and it's in an occupying status.
    expect(appointmentsForSlot).toHaveLength(1);
    expect(["held"]).toContain(appointmentsForSlot?.[0]?.status);

    // Exactly one appointment.held audit_events row -- proves the RPC's
    // internal logic ran to completion exactly once for the winner, and
    // never partially executed (no audit row without a matching
    // appointment, or vice versa) for any of the losers.
    expect(auditRows).toHaveLength(1);

    // No deadlock: a Postgres deadlock surfaces as SQLSTATE 40P01, which
    // holdAppointmentSlot's mapRpcError() would bucket into
    // "invalid_request" (its catch-all), not "slot_conflict" -- already
    // covered by the otherFailures assertion above being empty, stated
    // explicitly here for clarity.
    expect(conflicts.length + successes.length).toBe(CONCURRENCY);
  });
});
