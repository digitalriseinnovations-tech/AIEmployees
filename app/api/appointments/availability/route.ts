import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { computeAvailableSlots } from "@/lib/appointments/availability";

// Always evaluated per-request -- depends on live session and database
// state, same reasoning as app/api/diagnostics/route.ts.
export const dynamic = "force-dynamic";

/**
 * Thin read-path wrapper around computeAvailableSlots(). No booking UI is
 * implemented here or anywhere else this sprint -- this route exists so a
 * future Website UI can be wired up without also needing to build the
 * backend, per this task's explicit "API Boundary" instruction.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const businessId = params.get("businessId");
  const serviceId = params.get("serviceId");
  const resourceId = params.get("resourceId") ?? undefined;
  const dateFromRaw = params.get("dateFrom");
  const dateToRaw = params.get("dateTo");

  if (!businessId || !serviceId || !dateFromRaw || !dateToRaw) {
    return NextResponse.json(
      { error: "invalid_request", message: "businessId, serviceId, dateFrom, and dateTo are required" },
      { status: 400 },
    );
  }

  const dateFrom = new Date(dateFromRaw);
  const dateTo = new Date(dateToRaw);
  if (Number.isNaN(dateFrom.getTime()) || Number.isNaN(dateTo.getTime())) {
    return NextResponse.json({ error: "invalid_request", message: "dateFrom/dateTo must be valid dates" }, { status: 400 });
  }

  const slots = await computeAvailableSlots(supabase, {
    businessId,
    serviceId,
    resourceId,
    dateFrom,
    dateTo,
  });

  return NextResponse.json({ slots });
}
