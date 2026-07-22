import { NextResponse } from "next/server";
import { getServerRuntimeEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { hasAnyActiveMembership } from "@/lib/auth/tenant-context";

// Always evaluated per-request — this route must never be statically
// cached or prerendered, since its response depends on the caller's
// session and live database state.
export const dynamic = "force-dynamic";

/**
 * Internal diagnostic route for verifying the Supabase/tenancy foundation
 * is wired correctly.
 *
 * - Disabled by default; requires DIAGNOSTICS_ENABLED="true" in ANY
 *   environment, including production. Returns 404 (not 403) when
 *   disabled, so its existence isn't revealed to an unauthenticated prober.
 * - Requires an authenticated user once enabled.
 * - Never returns secret values, database URLs, service-role information,
 *   raw exceptions, or stack traces — only the fixed safe boolean shape.
 */
export async function GET() {
  const { DIAGNOSTICS_ENABLED } = getServerRuntimeEnv();

  if (!DIAGNOSTICS_ENABLED) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const supabase = await createClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();

    if (userError || !userData?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let databaseReachable = false;
    try {
      const { error } = await supabase.from("profiles").select("id").limit(1);
      databaseReachable = !error;
    } catch {
      databaseReachable = false;
    }

    const activeMembershipFound = await hasAnyActiveMembership();

    return NextResponse.json({
      configured: true,
      authenticated: true,
      databaseReachable,
      activeMembershipFound,
    });
  } catch {
    // Configuration itself failed (e.g. invalid public env) — never leak
    // the raw exception or stack trace, only the safe fixed shape.
    return NextResponse.json({
      configured: false,
      authenticated: false,
      databaseReachable: false,
      activeMembershipFound: false,
    });
  }
}
