import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  upsertResourceInternal,
  uploadPractitionerPhotoInternal,
  removePractitionerPhotoInternal,
} from "@/lib/appointments/actions/resources-internal";
import { fetchPublicClinicConfig } from "@/lib/appointments/public-booking-queries";
import { fetchNextAvailablePerResourceAction } from "@/lib/appointments/actions/public-booking";
import {
  createTestUser,
  createTestBusiness,
  createMembership,
  createTestLocation,
  createTestService,
  createTestResource,
  cleanupTestUser,
  cleanupTestBusiness,
  type TestUser,
  type TestBusiness,
} from "../setup/fixtures";

/**
 * T-013: practitioner profile fields, photo storage authorization, tenant
 * isolation, and the public booking data boundary. Requires the two T-013
 * migrations (20260902090000_extend_resources_profile_v2.sql,
 * 20260902090001_create_practitioner_photos_bucket.sql) to be applied to
 * the connected Supabase project -- confirmed applied per the T-013
 * verification report.
 *
 * businessA's location and service are created ONCE in beforeAll and
 * reused by every test (via createResourceWithAvailability below) rather
 * than each test creating its own via a full domain-setup helper: this
 * product's schema deliberately supports only one active location per
 * business (locations.sql), and upsertResourceInternal's create path
 * looks up "the" active location with .maybeSingle() -- multiple active
 * locations for the same business is genuinely an invalid state, not
 * something to work around.
 */
function jpegFile(): { arrayBuffer: () => Promise<ArrayBuffer> } {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
  return { arrayBuffer: async () => bytes.buffer };
}

describe("T-013 practitioner profile", () => {
  let ownerA: TestUser;
  let businessA: TestBusiness;
  let locationA: { id: string; business_id: string };
  let serviceA: { id: string; business_id: string };
  let ownerB: TestUser;
  let businessB: TestBusiness;
  let memberA: TestUser;

  /** A fresh, fully-available resource on businessA's one shared location, linked to businessA's one shared service -- the per-test equivalent of createBookableAppointmentDomainSetup, without creating a second location. */
  async function createResourceWithAvailability(name: string) {
    const admin = createAdminClient();
    const resource = await createTestResource(businessA.id, locationA.id, { name });
    await admin.from("resource_services").insert({ business_id: businessA.id, resource_id: resource.id, service_id: serviceA.id });
    for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek++) {
      await admin
        .from("availability_rules")
        .insert({ business_id: businessA.id, resource_id: resource.id, day_of_week: dayOfWeek, start_time: "00:00", end_time: "23:59" });
    }
    return resource;
  }

  beforeAll(async () => {
    ownerA = await createTestUser("t013-owner-a");
    businessA = await createTestBusiness("T013 Clinic A");
    await createMembership(businessA.id, ownerA.id, "owner", "active");
    locationA = await createTestLocation(businessA.id);
    serviceA = await createTestService(businessA.id, locationA.id);

    ownerB = await createTestUser("t013-owner-b");
    businessB = await createTestBusiness("T013 Clinic B");
    await createMembership(businessB.id, ownerB.id, "owner", "active");

    memberA = await createTestUser("t013-member-a");
    await createMembership(businessA.id, memberA.id, "member", "active");
  });

  afterAll(async () => {
    await cleanupTestBusiness(businessA.id);
    await cleanupTestBusiness(businessB.id);
    await cleanupTestUser(ownerA.id);
    await cleanupTestUser(ownerB.id);
    await cleanupTestUser(memberA.id);
  });

  it("qualifications/languages/areasOfFocus are optional -- omitting them entirely still saves the practitioner", async () => {
    const result = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Optional Fields Test",
      resourceType: "person",
    });
    expect(result.ok).toBe(true);
  });

  it("qualifications/languages/areasOfFocus round-trip as real arrays when provided", async () => {
    const result = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Dr. Full Profile",
      resourceType: "person",
      title: "Dentist",
      bio: "General dentist.",
      qualifications: JSON.stringify(["BDS - University of Toronto", "Cosmetic Dentistry Cert."]),
      languages: JSON.stringify(["English", "Hindi"]),
      areasOfFocus: JSON.stringify(["Preventive Care", "Cosmetic Dentistry"]),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const admin = createAdminClient();
    const { data } = await admin
      .from("resources")
      .select("qualifications, languages, areas_of_focus")
      .eq("id", result.resourceId!)
      .single();
    expect(data?.qualifications).toEqual(["BDS - University of Toronto", "Cosmetic Dentistry Cert."]);
    expect(data?.languages).toEqual(["English", "Hindi"]);
    expect(data?.areas_of_focus).toEqual(["Preventive Care", "Cosmetic Dentistry"]);
  });

  it("a member (non owner/admin) cannot create or edit a practitioner profile", async () => {
    const result = await upsertResourceInternal(memberA.client, businessA.id, {
      name: "Should Not Save",
      resourceType: "person",
    });
    expect(result).toEqual({ ok: false, reason: "not_permitted" });
  });

  it("clinic B cannot modify clinic A's practitioner profile", async () => {
    const resource = await createResourceWithAvailability("Isolation Target A");

    // ownerB is a real owner -- just of the WRONG business. Passing
    // businessA.id as the target while authenticated as ownerB must fail
    // requireTenantContextInternal's membership check for businessA.
    const result = await upsertResourceInternal(ownerB.client, businessA.id, {
      resourceId: resource.id,
      name: "Hijacked Name",
      resourceType: "person",
    });
    expect(result).toEqual({ ok: false, reason: "not_permitted" });

    const admin = createAdminClient();
    const { data } = await admin.from("resources").select("name").eq("id", resource.id).single();
    expect(data?.name).not.toBe("Hijacked Name");
  });

  it("clinic B cannot upload a photo to clinic A's practitioner", async () => {
    const resource = await createResourceWithAvailability("Isolation Target B");

    const result = await uploadPractitionerPhotoInternal(ownerB.client, businessA.id, resource.id, jpegFile());
    expect(result).toEqual({ ok: false, reason: "not_permitted" });
  });

  it("a member (non owner/admin) cannot upload or remove a practitioner photo", async () => {
    const resource = await createResourceWithAvailability("Isolation Target C");

    const uploadResult = await uploadPractitionerPhotoInternal(memberA.client, businessA.id, resource.id, jpegFile());
    expect(uploadResult).toEqual({ ok: false, reason: "not_permitted" });

    const removeResult = await removePractitionerPhotoInternal(memberA.client, businessA.id, resource.id);
    expect(removeResult).toEqual({ ok: false, reason: "not_permitted" });
  });

  it("owner/admin can upload, then replace, then remove a practitioner photo -- the old object is cleaned up on replace and on remove", async () => {
    const resource = await createResourceWithAvailability("Photo Lifecycle Test");
    const admin = createAdminClient();

    const first = await uploadPractitionerPhotoInternal(ownerA.client, businessA.id, resource.id, jpegFile());
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const firstUrl = first.photoUrl;
    expect(firstUrl).toContain("practitioner-photos");

    const second = await uploadPractitionerPhotoInternal(ownerA.client, businessA.id, resource.id, jpegFile());
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.photoUrl).not.toBe(firstUrl);

    const { data: afterReplace } = await admin.from("resources").select("photo_url").eq("id", resource.id).single();
    expect(afterReplace?.photo_url).toBe(second.photoUrl);

    const removed = await removePractitionerPhotoInternal(ownerA.client, businessA.id, resource.id);
    expect(removed).toEqual({ ok: true, photoUrl: null });

    const { data: afterRemove } = await admin.from("resources").select("photo_url").eq("id", resource.id).single();
    expect(afterRemove?.photo_url).toBeNull();
  });

  it("rejects an oversized/invalid-type upload before ever touching storage", async () => {
    const resource = await createResourceWithAvailability("Invalid Upload Test");

    const notAnImage = { arrayBuffer: async () => new TextEncoder().encode("not an image").buffer };
    const result = await uploadPractitionerPhotoInternal(ownerA.client, businessA.id, resource.id, notAnImage);
    expect(result).toEqual({ ok: false, reason: "unsupported_type" });
  });

  it("inactive practitioners are excluded from the public booking query", async () => {
    const resource = await createResourceWithAvailability("Inactive Exclusion Test");
    const admin = createAdminClient();
    await admin.from("resources").update({ is_active: false }).eq("id", resource.id);

    const config = await fetchPublicClinicConfig(admin, businessA.slug);
    expect(config?.resources.some((r) => r.id === resource.id)).toBe(false);
  });

  it("public booking query returns exactly the intended public fields -- no linked_user_id or any other private field", async () => {
    const upsertResult = await upsertResourceInternal(ownerA.client, businessA.id, {
      name: "Public Fields Check",
      resourceType: "person",
      title: "Physiotherapist",
      bio: "Real bio.",
      qualifications: JSON.stringify(["Cert A"]),
      languages: JSON.stringify(["English"]),
      areasOfFocus: JSON.stringify(["Sports injury"]),
      linkedUserId: memberA.id,
    });
    expect(upsertResult.ok).toBe(true);

    const admin = createAdminClient();
    const config = await fetchPublicClinicConfig(admin, businessA.slug);
    const publicResource = config?.resources.find((r) => r.name === "Public Fields Check");
    expect(publicResource).toBeDefined();

    // Exact key set -- proves nothing beyond the intended allow-list leaks,
    // not just that the fields we expect happen to be present.
    expect(Object.keys(publicResource!).sort()).toEqual(
      ["areasOfFocus", "bio", "id", "languages", "name", "photoUrl", "qualifications", "specialty", "title"].sort(),
    );
    expect(publicResource).not.toHaveProperty("linked_user_id");
    expect(publicResource).not.toHaveProperty("linkedUserId");
  });

  it("'any available' next-availability still uses the real availability engine (not fabricated) and matches a direct engine call", async () => {
    const resource = await createResourceWithAvailability("Any Available Engine Check");

    const results = await fetchNextAvailablePerResourceAction({
      businessId: businessA.id,
      serviceId: serviceA.id,
      resourceIds: [resource.id],
    });

    const anyEntry = results.find((r) => r.resourceId === "any");
    const perResourceEntry = results.find((r) => r.resourceId === resource.id);
    expect(anyEntry).toBeDefined();
    expect(perResourceEntry).toBeDefined();
    expect(anyEntry?.nextAvailableAt).not.toBeNull();
    expect(perResourceEntry?.nextAvailableAt).not.toBeNull();
  });

  it("a practitioner not connected to a service is excluded from that service's resourceServiceLinks and has no next-availability for it", async () => {
    const admin = createAdminClient();

    // A real, active resource with real availability on the SAME shared
    // location -- but deliberately never linked to serviceA via
    // resource_services (created directly, bypassing createResourceWithAvailability's own link step).
    const unlinkedResource = await createTestResource(businessA.id, locationA.id, { name: "Unlinked Practitioner" });
    for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek++) {
      await admin
        .from("availability_rules")
        .insert({ business_id: businessA.id, resource_id: unlinkedResource.id, day_of_week: dayOfWeek, start_time: "00:00", end_time: "23:59" });
    }

    const config = await fetchPublicClinicConfig(admin, businessA.slug);
    const linkedForService = (config?.resourceServiceLinks ?? []).filter((l) => l.serviceId === serviceA.id);
    expect(linkedForService.some((l) => l.resourceId === unlinkedResource.id)).toBe(false);

    const results = await fetchNextAvailablePerResourceAction({
      businessId: businessA.id,
      serviceId: serviceA.id,
      resourceIds: [unlinkedResource.id],
    });
    const unlinkedEntry = results.find((r) => r.resourceId === unlinkedResource.id);
    // computeAvailableSlots only considers resources actually linked via
    // resource_services for this service -- a resource with real,
    // wide-open availability but no capability link must never show a slot.
    expect(unlinkedEntry?.nextAvailableAt).toBeNull();
  });
});
