import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { requireTenantContextInternal } from "@/lib/auth/tenant-context-internal";
import { isValidIanaTimeZone } from "@/lib/appointments/timezones";

type Client = SupabaseClient<Database>;

export type LocationActionResult =
  | { ok: true }
  | {
      ok: false;
      reason: "invalid_input" | "not_permitted" | "server_error";
      fieldErrors?: { name?: string; timezone?: string };
    };

const locationSchema = z.object({
  name: z.string().trim().min(1, "Location name is required"),
  timezone: z.string().refine(isValidIanaTimeZone, "Select a valid timezone"),
  address: z.string().trim().optional(),
  phone: z.string().trim().optional(),
});

/**
 * INTERNAL implementation only -- takes an already-constructed client and
 * an already-resolved businessId, exactly like
 * lib/auth/tenant-context-internal.ts. This exists so the role check and
 * validation/persistence logic can be exercised by tests (which run
 * outside any Next.js request scope) against a real, signed-in test
 * client. The "use server" wrapper in location.ts is the only sanctioned
 * entry point for application code -- it resolves the real user/business
 * from the caller's own session and forwards to this function; nothing
 * here ever trusts a client-supplied business id.
 */
export async function upsertLocationInternal(
  supabase: Client,
  businessId: string,
  input: {
    locationId?: string | null;
    name: unknown;
    timezone: unknown;
    address?: unknown;
    phone?: unknown;
  },
): Promise<LocationActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const parsed = locationSchema.safeParse({
    name: input.name,
    timezone: input.timezone,
    address: input.address ?? undefined,
    phone: input.phone ?? undefined,
  });
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return {
      ok: false,
      reason: "invalid_input",
      fieldErrors: { name: flat.name?.[0], timezone: flat.timezone?.[0] },
    };
  }

  // The MVP invariant is "at most one location per business" -- enforced
  // here, not just assumed from the UI always threading a locationId
  // hidden field correctly. If no locationId was supplied but a location
  // already exists for this business, update THAT row instead of
  // inserting a second one.
  let targetLocationId = input.locationId ?? null;
  if (!targetLocationId) {
    const { data: existing } = await supabase
      .from("locations")
      .select("id")
      .eq("business_id", businessId)
      .maybeSingle();
    targetLocationId = existing?.id ?? null;
  }

  if (targetLocationId) {
    const { error } = await supabase
      .from("locations")
      .update({
        name: parsed.data.name,
        timezone: parsed.data.timezone,
        address: parsed.data.address || null,
        phone: parsed.data.phone || null,
      })
      .eq("id", targetLocationId)
      .eq("business_id", businessId);
    if (error) return { ok: false, reason: "server_error" };
  } else {
    const { error } = await supabase.from("locations").insert({
      business_id: businessId,
      name: parsed.data.name,
      timezone: parsed.data.timezone,
      address: parsed.data.address || null,
      phone: parsed.data.phone || null,
    });
    if (error) return { ok: false, reason: "server_error" };
  }

  return { ok: true };
}
