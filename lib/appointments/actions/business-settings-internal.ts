import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { requireTenantContextInternal } from "@/lib/auth/tenant-context-internal";
import { isValidIanaTimeZone } from "@/lib/appointments/timezones";

type Client = SupabaseClient<Database>;

export type BusinessSettingsActionResult =
  | { ok: true }
  | {
      ok: false;
      reason: "invalid_input" | "not_permitted" | "server_error";
      fieldErrors?: { name?: string; timezone?: string };
    };

const businessSettingsSchema = z.object({
  name: z.string().trim().min(1, "Business name is required"),
  timezone: z.string().refine(isValidIanaTimeZone, "Select a valid timezone"),
});

/**
 * INTERNAL implementation only -- same DI pattern as every other
 * -internal.ts module (location-internal.ts, business-profile-internal.ts):
 * takes an already-constructed client and an already-resolved businessId,
 * never trusts a client-supplied one, and is the only thing tests exercise
 * directly. The "use server" wrapper in business-settings.ts is the only
 * sanctioned entry point for application code.
 *
 * This is the fix for a real reported bug: businesses.timezone previously
 * had no edit path at all (see the migration this RPC ships in). Every
 * consumer of the business timezone -- notification emails
 * (lib/notifications/dispatch.ts), the AI receptionist's sense of "today"
 * (lib/appointments/ai-conversation/orchestrator.ts), and the public
 * booking pages -- reads businesses.timezone, so correcting it here fixes
 * all of them at once without touching any of those call sites.
 */
export async function updateBusinessSettingsInternal(
  supabase: Client,
  businessId: string,
  input: { name: unknown; timezone: unknown },
): Promise<BusinessSettingsActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const parsed = businessSettingsSchema.safeParse({
    name: input.name,
    timezone: input.timezone,
  });
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return {
      ok: false,
      reason: "invalid_input",
      fieldErrors: { name: flat.name?.[0], timezone: flat.timezone?.[0] },
    };
  }

  // businesses has no table-level UPDATE grant at all (deliberate since
  // T-001) -- this RPC is the only write path, and re-checks owner/admin
  // membership itself (defense in depth on top of the check above).
  const { error } = await supabase.rpc("update_business_settings", {
    p_business_id: businessId,
    p_name: parsed.data.name,
    p_timezone: parsed.data.timezone,
  });
  if (error) return { ok: false, reason: "server_error" };

  return { ok: true };
}
