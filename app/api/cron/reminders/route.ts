import { NextRequest, NextResponse } from "next/server";
import { getCronEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { runReminderWorker } from "@/lib/appointments/reminders";

// Always evaluated per-request -- this route's whole purpose is to act on
// live database state (which appointments are due for a reminder right
// now), the same reasoning as every other dynamic route in this codebase.
export const dynamic = "force-dynamic";

/**
 * The reminder engine's external trigger. Intended to be invoked
 * periodically by a real scheduler (Vercel Cron, GitHub Actions cron, or
 * any other periodic HTTP caller) -- this route itself has no built-in
 * timer; see docs/implementation/T-010-REMINDER-AUTOMATION-REPORT.md for
 * how to wire one up.
 *
 * Protected by CRON_SECRET, checked against the standard
 * `Authorization: Bearer <secret>` header -- this is also the exact
 * convention Vercel Cron sends automatically for an env var literally
 * named CRON_SECRET, so no extra configuration is needed if this project
 * is deployed to Vercel and its Cron feature is enabled.
 *
 * Runs with the service-role admin client, the same reasoning as every
 * other server-only, no-session code path in this codebase (public
 * booking, T-009) -- there is no user session to scope an RLS-bound
 * client to for a system-triggered job.
 */
export async function GET(request: NextRequest) {
  let cronSecret: string;
  try {
    ({ CRON_SECRET: cronSecret } = getCronEnv());
  } catch {
    // Misconfiguration (missing/invalid secret) must fail closed, not open.
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }

  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  try {
    const result = await runReminderWorker(admin, { origin: request.nextUrl.origin });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron/reminders] worker run failed:", error);
    // Never leak the raw exception/stack trace in the response.
    return NextResponse.json({ ok: false, error: "worker_failed" }, { status: 500 });
  }
}
