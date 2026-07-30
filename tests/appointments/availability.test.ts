import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeAvailableSlots } from "@/lib/appointments/availability";
import {
  createTestBusiness,
  createTestLocation,
  createTestService,
  createTestResource,
  createTestAvailabilityRule,
  cleanupTestBusiness,
  type TestBusiness,
} from "../setup/fixtures";

// Requires a real Supabase project. Admin-client only for setup/reads --
// computeAvailableSlots() is a read-only query, so RLS-scoped access isn't
// under test here (that's tests/appointments/rls.test.ts's job elsewhere);
// the admin client is used purely for convenience.
describe("computeAvailableSlots", () => {
  let business: TestBusiness;

  beforeAll(async () => {
    business = await createTestBusiness("Availability Test Clinic");
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
  });

  function dayOfWeekFor(dateStr: string): number {
    return new Date(`${dateStr}T12:00:00Z`).getUTCDay();
  }

  it("generates a 15-minute grid of slots within a weekly rule's window", async () => {
    const location = await createTestLocation(business.id, { timezone: "UTC" });
    const service = await createTestService(business.id, location.id, { durationMinutes: 30 });
    const resource = await createTestResource(business.id, location.id);
    const admin = createAdminClient();
    await admin.from("resource_services").insert({
      business_id: business.id,
      resource_id: resource.id,
      service_id: service.id,
    });

    const testDate = "2026-08-10"; // a Monday
    await createTestAvailabilityRule(business.id, resource.id, {
      dayOfWeek: dayOfWeekFor(testDate),
      startTime: "09:00",
      endTime: "12:00",
    });

    const slots = await computeAvailableSlots(createAdminClient(), {
      businessId: business.id,
      serviceId: service.id,
      resourceId: resource.id,
      dateFrom: new Date(`${testDate}T00:00:00Z`),
      dateTo: new Date(`${testDate}T23:59:59Z`),
      now: new Date("2026-07-01T00:00:00Z"),
    });

    expect(slots.length).toBe(11); // 9:00..11:30 inclusive, 15-min grid, 30-min duration
    expect(slots[0]).toMatchObject({ startsAt: "2026-08-10T09:00:00.000Z", endsAt: "2026-08-10T09:30:00.000Z" });
    expect(slots[slots.length - 1]).toMatchObject({
      startsAt: "2026-08-10T11:30:00.000Z",
      endsAt: "2026-08-10T12:00:00.000Z",
    });
  });

  it("excludes slots that overlap an existing occupying appointment", async () => {
    const location = await createTestLocation(business.id, { timezone: "UTC" });
    const service = await createTestService(business.id, location.id, { durationMinutes: 30 });
    const resource = await createTestResource(business.id, location.id);
    const admin = createAdminClient();
    await admin.from("resource_services").insert({
      business_id: business.id,
      resource_id: resource.id,
      service_id: service.id,
    });

    const testDate = "2026-08-11"; // a Tuesday
    await createTestAvailabilityRule(business.id, resource.id, {
      dayOfWeek: dayOfWeekFor(testDate),
      startTime: "09:00",
      endTime: "11:00",
    });

    await admin.from("appointments").insert({
      business_id: business.id,
      location_id: location.id,
      resource_id: resource.id,
      service_id: service.id,
      starts_at: `${testDate}T10:00:00Z`,
      ends_at: `${testDate}T10:30:00Z`,
      status: "confirmed",
      source_channel: "website",
    });

    const slots = await computeAvailableSlots(createAdminClient(), {
      businessId: business.id,
      serviceId: service.id,
      resourceId: resource.id,
      dateFrom: new Date(`${testDate}T00:00:00Z`),
      dateTo: new Date(`${testDate}T23:59:59Z`),
      now: new Date("2026-07-01T00:00:00Z"),
    });

    const startTimes = slots.map((s) => s.startsAt);
    // No buffer configured (default 0): the appointment occupies exactly
    // [10:00, 10:30), so 09:45 (would end 10:15, overlaps) is excluded and
    // 10:30 (starts exactly at the appointment's end) IS available.
    expect(startTimes).not.toContain(`${testDate}T09:45:00.000Z`);
    expect(startTimes).not.toContain(`${testDate}T10:00:00.000Z`);
    expect(startTimes).toContain(`${testDate}T10:30:00.000Z`);
    expect(startTimes).toContain(`${testDate}T09:00:00.000Z`);
  });

  it("respects a service's buffer_after_minutes", async () => {
    const location = await createTestLocation(business.id, { timezone: "UTC" });
    const { data: service } = await createAdminClient()
      .from("services")
      .insert({
        business_id: business.id,
        location_id: location.id,
        name: "Buffered Service",
        duration_minutes: 30,
        buffer_after_minutes: 15,
      })
      .select("id")
      .single();
    const resource = await createTestResource(business.id, location.id);
    const admin = createAdminClient();
    await admin.from("resource_services").insert({
      business_id: business.id,
      resource_id: resource.id,
      service_id: service!.id,
    });

    const testDate = "2026-08-12"; // a Wednesday
    await createTestAvailabilityRule(business.id, resource.id, {
      dayOfWeek: dayOfWeekFor(testDate),
      startTime: "09:00",
      endTime: "11:00",
    });

    await admin.from("appointments").insert({
      business_id: business.id,
      location_id: location.id,
      resource_id: resource.id,
      service_id: service!.id,
      starts_at: `${testDate}T09:30:00Z`,
      ends_at: `${testDate}T10:00:00Z`,
      status: "confirmed",
      source_channel: "website",
    });

    const slots = await computeAvailableSlots(createAdminClient(), {
      businessId: business.id,
      serviceId: service!.id,
      resourceId: resource.id,
      dateFrom: new Date(`${testDate}T00:00:00Z`),
      dateTo: new Date(`${testDate}T23:59:59Z`),
      now: new Date("2026-07-01T00:00:00Z"),
    });

    const startTimes = slots.map((s) => s.startsAt);
    // buffer_after_minutes=15 extends the occupied window to 10:15 -- the
    // 10:00 slot must now be excluded, but 10:15 remains available.
    expect(startTimes).not.toContain(`${testDate}T10:00:00.000Z`);
    expect(startTimes).toContain(`${testDate}T10:15:00.000Z`);
  });

  it("respects a 'blocked' availability_override", async () => {
    const location = await createTestLocation(business.id, { timezone: "UTC" });
    const service = await createTestService(business.id, location.id, { durationMinutes: 30 });
    const resource = await createTestResource(business.id, location.id);
    const admin = createAdminClient();
    await admin.from("resource_services").insert({
      business_id: business.id,
      resource_id: resource.id,
      service_id: service.id,
    });

    const testDate = "2026-08-13"; // a Thursday
    await createTestAvailabilityRule(business.id, resource.id, {
      dayOfWeek: dayOfWeekFor(testDate),
      startTime: "09:00",
      endTime: "12:00",
    });
    await admin.from("availability_overrides").insert({
      business_id: business.id,
      resource_id: resource.id,
      override_type: "blocked",
      starts_at: `${testDate}T09:00:00Z`,
      ends_at: `${testDate}T10:00:00Z`,
    });

    const slots = await computeAvailableSlots(createAdminClient(), {
      businessId: business.id,
      serviceId: service.id,
      resourceId: resource.id,
      dateFrom: new Date(`${testDate}T00:00:00Z`),
      dateTo: new Date(`${testDate}T23:59:59Z`),
      now: new Date("2026-07-01T00:00:00Z"),
    });

    const startTimes = slots.map((s) => s.startsAt);
    expect(startTimes).not.toContain(`${testDate}T09:00:00.000Z`);
    expect(startTimes).not.toContain(`${testDate}T09:30:00.000Z`);
    expect(startTimes).toContain(`${testDate}T10:00:00.000Z`);
  });

  it("respects minimum notice hours", async () => {
    const location = await createTestLocation(business.id, { timezone: "UTC" });
    const service = await createTestService(business.id, location.id, { durationMinutes: 30 });
    const resource = await createTestResource(business.id, location.id);
    const admin = createAdminClient();
    await admin.from("resource_services").insert({
      business_id: business.id,
      resource_id: resource.id,
      service_id: service.id,
    });

    const testDate = "2026-08-14"; // a Friday
    await createTestAvailabilityRule(business.id, resource.id, {
      dayOfWeek: dayOfWeekFor(testDate),
      startTime: "09:00",
      endTime: "12:00",
    });

    const slots = await computeAvailableSlots(createAdminClient(), {
      businessId: business.id,
      serviceId: service.id,
      resourceId: resource.id,
      dateFrom: new Date(`${testDate}T00:00:00Z`),
      dateTo: new Date(`${testDate}T23:59:59Z`),
      now: new Date(`${testDate}T08:00:00Z`), // "now" is the same morning
      minimumNoticeHours: 3, // earliest allowed start: 11:00
    });

    const startTimes = slots.map((s) => s.startsAt);
    expect(startTimes).not.toContain(`${testDate}T09:00:00.000Z`);
    expect(startTimes).not.toContain(`${testDate}T10:45:00.000Z`);
    expect(startTimes).toContain(`${testDate}T11:00:00.000Z`);
  });

  it("respects the booking horizon", async () => {
    const location = await createTestLocation(business.id, { timezone: "UTC" });
    const service = await createTestService(business.id, location.id, { durationMinutes: 30 });
    const resource = await createTestResource(business.id, location.id);
    const admin = createAdminClient();
    await admin.from("resource_services").insert({
      business_id: business.id,
      resource_id: resource.id,
      service_id: service.id,
    });

    // Wide-open weekly rule so the only limiting factor under test is the horizon.
    for (let d = 0; d <= 6; d++) {
      await createTestAvailabilityRule(business.id, resource.id, { dayOfWeek: d, startTime: "09:00", endTime: "10:00" });
    }

    const now = new Date("2026-09-01T00:00:00Z");
    const slots = await computeAvailableSlots(createAdminClient(), {
      businessId: business.id,
      serviceId: service.id,
      resourceId: resource.id,
      dateFrom: now,
      dateTo: new Date("2026-09-30T23:59:59Z"),
      now,
      bookingHorizonDays: 5,
    });

    const latest = slots.reduce((max, s) => (s.startsAt > max ? s.startsAt : max), "");
    expect(new Date(latest).getTime()).toBeLessThanOrEqual(now.getTime() + 5 * 24 * 60 * 60 * 1000);
    expect(slots.some((s) => new Date(s.startsAt).getTime() > now.getTime() + 5 * 24 * 60 * 60 * 1000)).toBe(false);
  });

  it("'any available' (no resourceId) returns slots from every qualifying resource", async () => {
    const location = await createTestLocation(business.id, { timezone: "UTC" });
    const service = await createTestService(business.id, location.id, { durationMinutes: 30 });
    const resourceA = await createTestResource(business.id, location.id, { name: "Resource A" });
    const resourceB = await createTestResource(business.id, location.id, { name: "Resource B" });
    const admin = createAdminClient();
    await admin.from("resource_services").insert([
      { business_id: business.id, resource_id: resourceA.id, service_id: service.id },
      { business_id: business.id, resource_id: resourceB.id, service_id: service.id },
    ]);

    const testDate = "2026-08-17"; // a Monday
    const dow = dayOfWeekFor(testDate);
    await createTestAvailabilityRule(business.id, resourceA.id, { dayOfWeek: dow, startTime: "09:00", endTime: "09:30" });
    await createTestAvailabilityRule(business.id, resourceB.id, { dayOfWeek: dow, startTime: "10:00", endTime: "10:30" });

    const slots = await computeAvailableSlots(createAdminClient(), {
      businessId: business.id,
      serviceId: service.id,
      dateFrom: new Date(`${testDate}T00:00:00Z`),
      dateTo: new Date(`${testDate}T23:59:59Z`),
      now: new Date("2026-07-01T00:00:00Z"),
    });

    const resourceIds = new Set(slots.map((s) => s.resourceId));
    expect(resourceIds.has(resourceA.id)).toBe(true);
    expect(resourceIds.has(resourceB.id)).toBe(true);

    const onlyA = await computeAvailableSlots(createAdminClient(), {
      businessId: business.id,
      serviceId: service.id,
      resourceId: resourceA.id,
      dateFrom: new Date(`${testDate}T00:00:00Z`),
      dateTo: new Date(`${testDate}T23:59:59Z`),
      now: new Date("2026-07-01T00:00:00Z"),
    });
    expect(onlyA.every((s) => s.resourceId === resourceA.id)).toBe(true);
  });

  it("is timezone/DST-aware: the same local 09:00 rule produces different UTC instants in EDT vs. EST", async () => {
    const location = await createTestLocation(business.id, { timezone: "America/Toronto" });
    const service = await createTestService(business.id, location.id, { durationMinutes: 30 });
    const resource = await createTestResource(business.id, location.id);
    const admin = createAdminClient();
    await admin.from("resource_services").insert({
      business_id: business.id,
      resource_id: resource.id,
      service_id: service.id,
    });

    const summerDate = "2026-07-06"; // EDT, UTC-4
    const winterDate = "2026-11-02"; // EST (after the Nov 1, 2026 fall-back), UTC-5
    // Both dates are deliberately the same weekday (Monday) -- one rule
    // applies to both, which is the whole point: the SAME weekly rule must
    // resolve to a different UTC instant depending on which date it's
    // being evaluated against.
    expect(dayOfWeekFor(summerDate)).toBe(dayOfWeekFor(winterDate));
    await createTestAvailabilityRule(business.id, resource.id, {
      dayOfWeek: dayOfWeekFor(summerDate),
      startTime: "09:00",
      endTime: "09:30",
    });

    const summerSlots = await computeAvailableSlots(createAdminClient(), {
      businessId: business.id,
      serviceId: service.id,
      resourceId: resource.id,
      dateFrom: new Date(`${summerDate}T00:00:00Z`),
      dateTo: new Date(`${summerDate}T23:59:59Z`),
      now: new Date("2026-07-01T00:00:00Z"),
    });
    const winterSlots = await computeAvailableSlots(createAdminClient(), {
      businessId: business.id,
      serviceId: service.id,
      resourceId: resource.id,
      dateFrom: new Date(`${winterDate}T00:00:00Z`),
      dateTo: new Date(`${winterDate}T23:59:59Z`),
      now: new Date("2026-07-01T00:00:00Z"),
      bookingHorizonDays: 200, // winterDate is >60 days from "now" -- not what this test is checking
    });

    expect(summerSlots).toHaveLength(1);
    expect(winterSlots).toHaveLength(1);
    // 9am America/Toronto in July (EDT, UTC-4) = 13:00 UTC.
    expect(summerSlots[0].startsAt).toBe(`${summerDate}T13:00:00.000Z`);
    // 9am America/Toronto in November after the fall-back (EST, UTC-5) = 14:00 UTC.
    expect(winterSlots[0].startsAt).toBe(`${winterDate}T14:00:00.000Z`);
  });
});
