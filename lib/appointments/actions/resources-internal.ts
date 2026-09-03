import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { requireTenantContextInternal } from "@/lib/auth/tenant-context-internal";
import { validatePractitionerPhotoBytes, extractPractitionerPhotoStoragePath } from "@/lib/appointments/practitioner-photo-validation";

type Client = SupabaseClient<Database>;

const PRACTITIONER_PHOTOS_BUCKET = "practitioner-photos";

export type ResourceActionResult =
  | { ok: true; resourceId?: string }
  | {
      ok: false;
      reason: "invalid_input" | "not_permitted" | "no_location" | "server_error";
      fieldErrors?: { name?: string; resourceType?: string };
    };

export type PhotoActionResult =
  | { ok: true; photoUrl: string | null }
  | { ok: false; reason: "invalid_input" | "not_permitted" | "too_large" | "unsupported_type" | "server_error" };

/**
 * A tag-list field arrives as a JSON-encoded string array (from the
 * TagInput client component) or is simply absent. Deliberately lenient
 * rather than a hard validation failure -- these are optional, cosmetic
 * profile fields (T-013 Phase 2: "Do not make... mandatory"), so a
 * malformed submission normalizes to an empty list instead of blocking the
 * whole form save.
 */
function parseTagArrayInput(raw: unknown): string[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.trim())
      .filter((v) => v.length > 0 && v.length <= 80)
      .slice(0, 20);
  } catch {
    return [];
  }
}

// title/specialty/bio: display copy only, no behavior depends on them --
// generous but bounded lengths, not a rich-text field. Photo is managed
// entirely by uploadPractitionerPhotoInternal/removePractitionerPhotoInternal
// below (T-013), not this form -- there is no photoUrl field here anymore.
const resourceSchema = z.object({
  name: z.string().trim().min(1, "Resource name is required"),
  resourceType: z.enum(["person", "asset"], { message: "Select a resource type" }),
  title: z.string().trim().max(120).optional(),
  specialty: z.string().trim().max(160).optional(),
  bio: z.string().trim().max(1000).optional(),
  // Empty string means "unlink" -- a plain <select> has no clean way to
  // submit `null` directly, so the form sends "" and this maps it.
  linkedUserId: z.union([z.string().uuid(), z.literal("")]).optional(),
});

/** INTERNAL implementation only -- see location-internal.ts for the pattern this follows. */
export async function upsertResourceInternal(
  supabase: Client,
  businessId: string,
  input: {
    resourceId?: string | null;
    name: unknown;
    resourceType: unknown;
    title?: unknown;
    specialty?: unknown;
    bio?: unknown;
    qualifications?: unknown;
    languages?: unknown;
    areasOfFocus?: unknown;
    linkedUserId?: unknown;
  },
): Promise<ResourceActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const parsed = resourceSchema.safeParse({
    name: input.name,
    resourceType: input.resourceType,
    title: input.title,
    specialty: input.specialty,
    bio: input.bio,
    linkedUserId: input.linkedUserId,
  });
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return {
      ok: false,
      reason: "invalid_input",
      fieldErrors: { name: flat.name?.[0], resourceType: flat.resourceType?.[0] },
    };
  }

  // A linkedUserId, when supplied, must be an active member of THIS
  // business -- never trusted as-is (the <select> is populated from
  // list_business_members_for_linking, which is already business-scoped,
  // but this is server-side defense in depth against a tampered submission).
  // Uses is_active_business_member (T-010) rather than a plain table query
  // on the caller's own client: business_memberships_select_own (T-001)
  // only lets a user read their OWN membership row, so a direct query here
  // would always find nothing for a teammate other than the caller.
  if (parsed.data.linkedUserId) {
    const { data: isActiveMember } = await supabase.rpc("is_active_business_member", {
      p_business_id: businessId,
      p_user_id: parsed.data.linkedUserId,
    });
    if (!isActiveMember) return { ok: false, reason: "invalid_input" };
  }

  const qualifications = parseTagArrayInput(input.qualifications);
  const languages = parseTagArrayInput(input.languages);
  const areasOfFocus = parseTagArrayInput(input.areasOfFocus);

  const profileFields = {
    title: parsed.data.title || null,
    specialty: parsed.data.specialty || null,
    bio: parsed.data.bio || null,
    linked_user_id: parsed.data.linkedUserId || null,
    qualifications: qualifications.length > 0 ? qualifications : null,
    languages: languages.length > 0 ? languages : null,
    areas_of_focus: areasOfFocus.length > 0 ? areasOfFocus : null,
  };

  if (input.resourceId) {
    const { error } = await supabase
      .from("resources")
      .update({ name: parsed.data.name, resource_type: parsed.data.resourceType, ...profileFields })
      .eq("id", input.resourceId)
      .eq("business_id", businessId);
    if (error) return { ok: false, reason: "server_error" };
    return { ok: true };
  }

  const { data: location } = await supabase
    .from("locations")
    .select("id")
    .eq("business_id", businessId)
    .eq("is_active", true)
    .maybeSingle();
  if (!location) return { ok: false, reason: "no_location" };

  const { data: created, error } = await supabase
    .from("resources")
    .insert({
      business_id: businessId,
      location_id: location.id,
      name: parsed.data.name,
      resource_type: parsed.data.resourceType,
      ...profileFields,
    })
    .select("id")
    .single();
  if (error || !created) return { ok: false, reason: "server_error" };

  return { ok: true, resourceId: created.id };
}

/**
 * Upload-then-swap, never swap-then-upload: the new file is uploaded and
 * resources.photo_url is updated to point at it BEFORE the old object (if
 * any) is touched. If the DB update fails, the newly-uploaded object is
 * removed best-effort so it doesn't linger unreferenced -- but the
 * practitioner's existing photo_url (whatever it was before this call) is
 * never left broken, since it's only overwritten after a successful
 * upload+DB update. If the OLD object's cleanup delete fails (e.g. a
 * transient storage error), that object is simply orphaned in the bucket:
 * unreferenced by any row, harmless, but not automatically retried -- this
 * is the one honestly-documented limitation of this flow (see the T-013
 * report). The reverse ordering (delete-old-then-upload-new) was
 * deliberately rejected: it can leave a practitioner with NO photo at all
 * if the new upload then fails, which is worse than a harmless orphan.
 */
export async function uploadPractitionerPhotoInternal(
  supabase: Client,
  businessId: string,
  resourceId: string,
  file: { arrayBuffer: () => Promise<ArrayBuffer> },
): Promise<PhotoActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const { data: existing } = await supabase
    .from("resources")
    .select("id, photo_url")
    .eq("id", resourceId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!existing) return { ok: false, reason: "invalid_input" };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validatePractitionerPhotoBytes(bytes);
  if (!validation.ok) return { ok: false, reason: validation.reason };

  const path = `${businessId}/${resourceId}/${crypto.randomUUID()}.${validation.ext}`;
  const { error: uploadError } = await supabase.storage
    .from(PRACTITIONER_PHOTOS_BUCKET)
    .upload(path, bytes, { contentType: validation.mime, upsert: false });
  if (uploadError) return { ok: false, reason: "server_error" };

  const { data: publicUrlData } = supabase.storage.from(PRACTITIONER_PHOTOS_BUCKET).getPublicUrl(path);
  const newPhotoUrl = publicUrlData.publicUrl;

  const { error: updateError } = await supabase
    .from("resources")
    .update({ photo_url: newPhotoUrl })
    .eq("id", resourceId)
    .eq("business_id", businessId);

  if (updateError) {
    try {
      await supabase.storage.from(PRACTITIONER_PHOTOS_BUCKET).remove([path]);
    } catch {
      // Best-effort only -- see the function-level comment.
    }
    return { ok: false, reason: "server_error" };
  }

  if (existing.photo_url) {
    const oldPath = extractPractitionerPhotoStoragePath(existing.photo_url);
    if (oldPath) {
      try {
        await supabase.storage.from(PRACTITIONER_PHOTOS_BUCKET).remove([oldPath]);
      } catch {
        // Best-effort only -- see the function-level comment.
      }
    }
  }

  return { ok: true, photoUrl: newPhotoUrl };
}

/** Same ordering discipline as upload: photo_url is cleared before the storage object is deleted, and the delete is best-effort. */
export async function removePractitionerPhotoInternal(
  supabase: Client,
  businessId: string,
  resourceId: string,
): Promise<PhotoActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const { data: existing } = await supabase
    .from("resources")
    .select("id, photo_url")
    .eq("id", resourceId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!existing) return { ok: false, reason: "invalid_input" };
  if (!existing.photo_url) return { ok: true, photoUrl: null };

  const { error: updateError } = await supabase
    .from("resources")
    .update({ photo_url: null })
    .eq("id", resourceId)
    .eq("business_id", businessId);
  if (updateError) return { ok: false, reason: "server_error" };

  const oldPath = extractPractitionerPhotoStoragePath(existing.photo_url);
  if (oldPath) {
    try {
      await supabase.storage.from(PRACTITIONER_PHOTOS_BUCKET).remove([oldPath]);
    } catch {
      // Best-effort only -- see uploadPractitionerPhotoInternal's comment.
    }
  }

  return { ok: true, photoUrl: null };
}

export type LinkableMember = { userId: string; fullName: string | null };

/**
 * Powers the "link this practitioner to a team member" picker. Delegates
 * entirely to list_business_members_for_linking (T-010) -- profiles has
 * no cross-member read grant otherwise (profiles_select_own, T-001), so
 * this RPC is the only way an owner/admin can see teammates' display
 * names at all. Returns an empty list rather than an error for a
 * non-owner/admin caller (the RPC's own fail-safe design), so this is
 * intentionally not gated by requireTenantContextInternal here -- the
 * page that calls this already restricts the whole "resources" section to
 * canEditConfiguration() roles.
 */
export async function listLinkableMembersInternal(supabase: Client, businessId: string): Promise<LinkableMember[]> {
  const { data } = await supabase.rpc("list_business_members_for_linking", { p_business_id: businessId });
  return (data ?? []).map((row) => ({ userId: row.user_id, fullName: row.full_name }));
}

/** No hard delete -- same reasoning as services (resources are ON DELETE RESTRICT-referenced by appointments). */
export async function setResourceActiveInternal(
  supabase: Client,
  businessId: string,
  resourceId: string,
  isActive: boolean,
): Promise<ResourceActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const { error } = await supabase
    .from("resources")
    .update({ is_active: isActive })
    .eq("id", resourceId)
    .eq("business_id", businessId);
  if (error) return { ok: false, reason: "server_error" };

  return { ok: true };
}

/**
 * Toggles a resource<->service capability mapping. Hard insert/delete on
 * resource_services is safe -- per docs/appointment-ai/03-DATA-MODEL.md,
 * it's a pure capability link, not a historical record.
 */
export async function setResourceServiceCapabilityInternal(
  supabase: Client,
  businessId: string,
  resourceId: string,
  serviceId: string,
  enabled: boolean,
): Promise<ResourceActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  // Re-verify both sides belong to the caller's own business before
  // writing the link -- resourceId/serviceId arrive as plain string
  // arguments, never trusted as business-scoped on their own.
  const { data: resource } = await supabase
    .from("resources")
    .select("id")
    .eq("id", resourceId)
    .eq("business_id", businessId)
    .maybeSingle();
  const { data: service } = await supabase
    .from("services")
    .select("id")
    .eq("id", serviceId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!resource || !service) return { ok: false, reason: "invalid_input" };

  if (enabled) {
    const { error } = await supabase.from("resource_services").insert({
      business_id: businessId,
      resource_id: resourceId,
      service_id: serviceId,
    });
    // A duplicate-link attempt (unique constraint) is not a real error
    // from the user's point of view -- the desired end state (linked)
    // already holds.
    if (error && error.code !== "23505") return { ok: false, reason: "server_error" };
  } else {
    const { error } = await supabase
      .from("resource_services")
      .delete()
      .eq("business_id", businessId)
      .eq("resource_id", resourceId)
      .eq("service_id", serviceId);
    if (error) return { ok: false, reason: "server_error" };
  }

  return { ok: true };
}
