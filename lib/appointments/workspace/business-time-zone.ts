import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

/**
 * A single, cheap lookup for the business's own display timezone --
 * separate from lib/auth/tenant-context (deliberately not added there:
 * that module is shared, heavily tested authorization plumbing, and this
 * is display-only data with no bearing on access control). Every
 * workspace page that renders a time needs this instead of letting
 * toLocaleTimeString/toLocaleDateString fall back to the server process's
 * own default timezone, which is what caused the original bug.
 */
export async function fetchBusinessTimeZone(supabase: SupabaseClient<Database>, businessId: string): Promise<string> {
  const { data } = await supabase.from("businesses").select("timezone").eq("id", businessId).maybeSingle();
  return data?.timezone ?? "UTC";
}
