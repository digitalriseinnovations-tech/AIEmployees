import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { holdAppointmentSlot, httpStatusForBookingFailure } from "@/lib/appointments/booking";

export const dynamic = "force-dynamic";

/**
 * Thin wrapper around holdAppointmentSlot(). Delegates entirely to the
 * booking service and the hold_appointment_slot RPC -- no business logic
 * lives here. No booking UI links to this route yet.
 */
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

  const { businessId, serviceId, resourceId, startsAt, sourceChannel, holdMinutes, correlationId } = body as {
    businessId?: string;
    serviceId?: string;
    resourceId?: string;
    startsAt?: string;
    sourceChannel?: string;
    holdMinutes?: number;
    correlationId?: string;
  };

  if (!businessId || !serviceId || !resourceId || !startsAt) {
    return NextResponse.json(
      { error: "invalid_request", message: "businessId, serviceId, resourceId, and startsAt are required" },
      { status: 400 },
    );
  }

  const result = await holdAppointmentSlot(supabase, {
    businessId,
    serviceId,
    resourceId,
    startsAt,
    sourceChannel,
    holdMinutes,
    correlationId,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.reason, correlationId: result.correlationId },
      { status: httpStatusForBookingFailure(result.reason) },
    );
  }

  return NextResponse.json({
    appointmentId: result.value.appointmentId,
    heldUntil: result.value.heldUntil,
    correlationId: result.correlationId,
  });
}
