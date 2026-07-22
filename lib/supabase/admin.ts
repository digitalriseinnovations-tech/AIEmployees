import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getPublicEnv, getSupabaseAdminEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

// -----------------------------------------------------------------------
// SERVER-ONLY SAFEGUARD
// -----------------------------------------------------------------------
// This client uses the service-role key and bypasses Row Level Security
// entirely. It must never run in a browser context. This throws
// immediately if the module is ever evaluated where `window` exists,
// as a hard guard against accidental import into client-bundled code
// (in addition to it never being imported from any "use client" file,
// general application route, or normal tenant data access path).
if (typeof window !== "undefined") {
  throw new Error(
    "lib/supabase/admin.ts was loaded in a browser context. This module " +
      "uses the Supabase service-role key and must never run in the browser. " +
      "It is restricted to tests, fixtures, and controlled server-only scripts.",
  );
}

/**
 * Service-role Supabase client. Bypasses Row Level Security.
 *
 * Restricted to: tests, fixtures, controlled scripts, and explicitly
 * server-only administrative utilities.
 *
 * Never import this from: client components, general application routes,
 * normal tenant data access, or the diagnostic endpoint. The diagnostic
 * endpoint uses the authenticated server client (lib/supabase/server.ts)
 * and normal RLS, not this client.
 */
export function createAdminClient() {
  const publicEnv = getPublicEnv();
  const adminEnv = getSupabaseAdminEnv();

  return createSupabaseClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    adminEnv.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    },
  );
}
