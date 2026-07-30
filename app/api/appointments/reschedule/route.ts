import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requestAppointmentReschedule, httpStatusForBookingFailure } from "@/lib/appointments/booking";

export const dynamic = "force-dynamic";

/** Thin wrapper around requestAppointmentReschedule(). See app/api/appointments/hold/route.ts for the shared shape. */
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

  const { appointmentId, newStartsAt, correlationId } = body as {
    appointmentId?: string;
    newStartsAt?: string;
    correlationId?: string;
  };

  if (!appointmentId || !newStartsAt) {
    return NextResponse.json(
      { error: "invalid_request", message: "appointmentId and newStartsAt are required" },
      { status: 400 },
    );
  }

  const result = await requestAppointmentReschedule(supabase, { appointmentId, newStartsAt, correlationId });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.reason, correlationId: result.correlationId },
      { status: httpStatusForBookingFailure(result.reason) },
    );
  }

  return NextResponse.json({
    appointmentId: result.value.appointmentId,
    startsAt: result.value.startsAt,
    endsAt: result.value.endsAt,
    correlationId: result.correlationId,
  });
}
