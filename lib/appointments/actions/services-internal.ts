import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { requireTenantContextInternal } from "@/lib/auth/tenant-context-internal";

type Client = SupabaseClient<Database>;

export type ServiceActionResult =
  | { ok: true }
  | {
      ok: false;
      reason: "invalid_input" | "not_permitted" | "no_location" | "server_error";
      fieldErrors?: {
        name?: string;
        durationMinutes?: string;
        bufferBeforeMinutes?: string;
        bufferAfterMinutes?: string;
      };
    };

const serviceSchema = z.object({
  name: z.string().trim().min(1, "Service name is required"),
  durationMinutes: z.coerce.number().int().positive("Duration must be greater than zero"),
  bufferBeforeMinutes: z.coerce.number().int().min(0, "Buffer before cannot be negative"),
  bufferAfterMinutes: z.coerce.number().int().min(0, "Buffer after cannot be negative"),
});

/** INTERNAL implementation only -- see location-internal.ts for the pattern this follows. */
export async function upsertServiceInternal(
  supabase: Client,
  businessId: string,
  input: {
    serviceId?: string | null;
    name: unknown;
    durationMinutes: unknown;
    bufferBeforeMinutes?: unknown;
    bufferAfterMinutes?: unknown;
  },
): Promise<ServiceActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const parsed = serviceSchema.safeParse({
    name: input.name,
    durationMinutes: input.durationMinutes,
    bufferBeforeMinutes: input.bufferBeforeMinutes ?? "0",
    bufferAfterMinutes: input.bufferAfterMinutes ?? "0",
  });
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return {
      ok: false,
      reason: "invalid_input",
      fieldErrors: {
        name: flat.name?.[0],
        durationMinutes: flat.durationMinutes?.[0],
        bufferBeforeMinutes: flat.bufferBeforeMinutes?.[0],
        bufferAfterMinutes: flat.bufferAfterMinutes?.[0],
      },
    };
  }

  if (input.serviceId) {
    const { error } = await supabase
      .from("services")
      .update({
        name: parsed.data.name,
        duration_minutes: parsed.data.durationMinutes,
        buffer_before_minutes: parsed.data.bufferBeforeMinutes,
        buffer_after_minutes: parsed.data.bufferAfterMinutes,
      })
      .eq("id", input.serviceId)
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

  const { error } = await supabase.from("services").insert({
    business_id: businessId,
    location_id: location.id,
    name: parsed.data.name,
    duration_minutes: parsed.data.durationMinutes,
    buffer_before_minutes: parsed.data.bufferBeforeMinutes,
    buffer_after_minutes: parsed.data.bufferAfterMinutes,
  });
  if (error) return { ok: false, reason: "server_error" };

  return { ok: true };
}

/**
 * Toggles a service's is_active flag. No hard delete: services are
 * referenced by appointments (ON DELETE RESTRICT) and by
 * resource_services, so deleting one could damage appointment history or
 * silently orphan a capability mapping -- deactivation is the only
 * destructive-ish action this schema safely supports, per
 * docs/appointment-ai/03-DATA-MODEL.md.
 */
export async function setServiceActiveInternal(
  supabase: Client,
  businessId: string,
  serviceId: string,
  isActive: boolean,
): Promise<ServiceActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const { error } = await supabase
    .from("services")
    .update({ is_active: isActive })
    .eq("id", serviceId)
    .eq("business_id", businessId);
  if (error) return { ok: false, reason: "server_error" };

  return { ok: true };
}
