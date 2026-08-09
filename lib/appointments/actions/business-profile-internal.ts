import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { requireTenantContextInternal } from "@/lib/auth/tenant-context-internal";

type Client = SupabaseClient<Database>;

export type BusinessProfileActionResult =
  | { ok: true }
  | {
      ok: false;
      reason: "invalid_input" | "not_permitted" | "server_error";
      fieldErrors?: { logoUrl?: string; description?: string };
    };

const businessProfileSchema = z.object({
  description: z.string().trim().max(500, "Keep the description under 500 characters").optional(),
  logoUrl: z.union([z.string().trim().url("Enter a valid URL"), z.literal("")]).optional(),
});

/**
 * The clinic-identity fields shown on the public booking page
 * (/book/{slug}) -- description and logo_url live on businesses, edited
 * here the same way location-internal.ts already edits address/phone on
 * locations. Same DI pattern as every other -internal.ts module: takes an
 * already-constructed client and an already-resolved businessId, never
 * trusts a client-supplied one.
 */
export async function upsertBusinessProfileInternal(
  supabase: Client,
  businessId: string,
  input: { description?: unknown; logoUrl?: unknown },
): Promise<BusinessProfileActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const parsed = businessProfileSchema.safeParse({
    description: input.description ?? undefined,
    logoUrl: input.logoUrl ?? undefined,
  });
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return {
      ok: false,
      reason: "invalid_input",
      fieldErrors: { description: flat.description?.[0], logoUrl: flat.logoUrl?.[0] },
    };
  }

  // businesses has no table-level UPDATE grant at all (deliberate since
  // T-001) -- this RPC is the only write path, and re-checks owner/admin
  // membership itself (defense in depth on top of the check above).
  const { error } = await supabase.rpc("update_business_profile", {
    p_business_id: businessId,
    p_description: parsed.data.description || undefined,
    p_logo_url: parsed.data.logoUrl || undefined,
  });
  if (error) return { ok: false, reason: "server_error" };

  return { ok: true };
}
