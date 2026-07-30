import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { cancelAppointment, httpStatusForBookingFailure } from "@/lib/appointments/booking";

export const dynamic = "force-dynamic";

/** Thin wrapper around cancelAppointment(). See app/api/appointments/hold/route.ts for the shared shape. */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_request", message: "Malformed JSON body" }, { status: 400 });
  }

  const { appointmentId, reason, correlationId } = body as {
    appointmentId?: string;
    reason?: string;
    correlationId?: string;
  };

  if (!appointmentId) {
    return NextResponse.json({ error: "invalid_request", message: "appointmentId is required" }, { status: 400 });
  }

  const result = await cancelAppointment(supabase, { appointmentId, reason, correlationId });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.reason, correlationId: result.correlationId },
      { status: httpStatusForBookingFailure(result.reason) },
    );
  }

  return NextResponse.json({
    appointmentId: result.value.appointmentId,
    status: result.value.status,
    correlationId: result.correlationId,
  });
}
