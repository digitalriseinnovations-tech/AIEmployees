import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchPublicClinicConfig, deriveBusinessHours } from "@/lib/appointments/public-booking-queries";
import {
  createTestBusiness,
  createBookableAppointmentDomainSetup,
  cleanupTestBusiness,
  type TestBusiness,
} from "../setup/fixtures";

describe("fetchPublicClinicConfig", () => {
  const admin = createAdminClient();
  let business: TestBusiness;
  let otherBusiness: TestBusiness;

  beforeAll(async () => {
    business = await createTestBusiness("Queries Public Clinic");
    await admin
      .from("businesses")
      .update({ description: "A friendly neighborhood clinic.", logo_url: "https://example.test/logo.png" })
      .eq("id", business.id);

    const setup = await createBookableAppointmentDomainSetup(business.id);
    await admin.from("locations").update({ address: "123 Main St", phone: "555-0123" }).eq("id", setup.location.id);

    otherBusiness = await createTestBusiness("Other Queries Public Clinic");
    await createBookableAppointmentDomainSetup(otherBusiness.id);
  });

  afterAll(async () => {
    await cleanupTestBusiness(business.id);
    await cleanupTestBusiness(otherBusiness.id);
  });

  it("returns the full public-safe config for an active business", async () => {
    const config = await fetchPublicClinicConfig(admin, business.slug);
    expect(config).not.toBeNull();
    expect(config?.businessName).toBe("Queries Public Clinic");
    expect(config?.description).toBe("A friendly neighborhood clinic.");
    expect(config?.logoUrl).toBe("https://example.test/logo.png");
    expect(config?.address).toBe("123 Main St");
    expect(config?.phone).toBe("555-0123");
    expect(config?.services.length).toBeGreaterThan(0);
    expect(config?.resources.length).toBeGreaterThan(0);
    expect(config?.resourceServiceLinks.length).toBeGreaterThan(0);
    expect(config?.businessHours.length).toBeGreaterThan(0);
  });

  it("returns null for an inactive (suspended) business", async () => {
    await admin.from("businesses").update({ status: "suspended" }).eq("id", business.id);
    const config = await fetchPublicClinicConfig(admin, business.slug);
    expect(config).toBeNull();
    await admin.from("businesses").update({ status: "active" }).eq("id", business.id);
  });

  it("returns null for a slug that does not exist", async () => {
    const config = await fetchPublicClinicConfig(admin, "no-such-clinic-slug-xyz");
    expect(config).toBeNull();
  });

  it("tenant isolation: one business's config never includes another business's services or resources", async () => {
    const config = await fetchPublicClinicConfig(admin, business.slug);
    const otherConfig = await fetchPublicClinicConfig(admin, otherBusiness.slug);
    expect(config).not.toBeNull();
    expect(otherConfig).not.toBeNull();

    const otherServiceIds = new Set(otherConfig!.services.map((s) => s.id));
    const otherResourceIds = new Set(otherConfig!.resources.map((r) => r.id));
    for (const s of config!.services) expect(otherServiceIds.has(s.id)).toBe(false);
    for (const r of config!.resources) expect(otherResourceIds.has(r.id)).toBe(false);
  });
});

describe("deriveBusinessHours", () => {
  it("returns the earliest open / latest close per day across multiple resources", () => {
    const rules = [
      { day_of_week: 1, start_time: "09:00:00", end_time: "17:00:00" },
      { day_of_week: 1, start_time: "08:00:00", end_time: "12:00:00" }, // a second practitioner, opens earlier
      { day_of_week: 2, start_time: "10:00:00", end_time: "18:00:00" },
    ];
    const hours = deriveBusinessHours(rules);
    expect(hours.find((h) => h.dayOfWeek === 1)).toMatchObject({ opens: "08:00:00", closes: "17:00:00" });
    expect(hours.find((h) => h.dayOfWeek === 2)).toMatchObject({ opens: "10:00:00", closes: "18:00:00" });
  });

  it("returns an empty array when there are no rules", () => {
    expect(deriveBusinessHours([])).toEqual([]);
  });

  it("orders days Monday-first for display", () => {
    const rules = [
      { day_of_week: 0, start_time: "10:00:00", end_time: "14:00:00" }, // Sunday
      { day_of_week: 3, start_time: "09:00:00", end_time: "17:00:00" }, // Wednesday
      { day_of_week: 1, start_time: "09:00:00", end_time: "17:00:00" }, // Monday
    ];
    const hours = deriveBusinessHours(rules);
    expect(hours.map((h) => h.dayOfWeek)).toEqual([1, 3, 0]);
  });
});
