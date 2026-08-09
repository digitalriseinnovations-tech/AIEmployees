import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { requireTenantContextInternal } from "@/lib/auth/tenant-context-internal";

type Client = SupabaseClient<Database>;

export type ResourceActionResult =
  | { ok: true; resourceId?: string }
  | {
      ok: false;
      reason: "invalid_input" | "not_permitted" | "no_location" | "server_error";
      fieldErrors?: { name?: string; resourceType?: string; photoUrl?: string };
    };

// title/specialty/bio: display copy only, no behavior depends on them --
// generous but bounded lengths, not a rich-text field. photoUrl: a plain
// URL string (no upload pipeline this sprint, per T-008 scope) -- validated
// as a well-formed URL when non-empty, never required.
const resourceSchema = z.object({
  name: z.string().trim().min(1, "Resource name is required"),
  resourceType: z.enum(["person", "asset"], { message: "Select a resource type" }),
  title: z.string().trim().max(120).optional(),
  specialty: z.string().trim().max(160).optional(),
  bio: z.string().trim().max(1000).optional(),
  photoUrl: z.union([z.string().trim().url("Enter a valid URL"), z.literal("")]).optional(),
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
    photoUrl?: unknown;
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
    photoUrl: input.photoUrl,
  });
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return {
      ok: false,
      reason: "invalid_input",
      fieldErrors: { name: flat.name?.[0], resourceType: flat.resourceType?.[0], photoUrl: flat.photoUrl?.[0] },
    };
  }

  const profileFields = {
    title: parsed.data.title || null,
    specialty: parsed.data.specialty || null,
    bio: parsed.data.bio || null,
    photo_url: parsed.data.photoUrl || null,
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
