import type { SupabaseClient, PostgrestError } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

/**
 * Same discriminated-union convention as lib/auth/tenant-context-internal.ts's
 * AuthzResult -- every function here takes an already-constructed,
 * signed-in Supabase client (never constructs one itself), so it is
 * exercised identically by API routes (which pass the real server client)
 * and by tests (which pass a signed-in test client). This is the "conflict
 * error mapping" this sprint's plan committed to: a caller never sees a
 * raw Postgres error or exclusion-violation code, only one of these
 * reasons.
 *
 * correlationId is present on BOTH branches, per this task's instruction --
 * it's the common tracing identifier threaded through appointment_events,
 * audit_events, and notification_jobs for the same operation, whether or
 * not the operation actually succeeded.
 */
export type BookingFailureReason =
  | "unauthenticated"
  | "not_permitted"
  | "invalid_request"
  | "slot_conflict"
  | "not_found"
  | "not_an_active_hold"
  | "not_confirmed";

export type BookingResult<T> =
  | { ok: true; value: T; correlationId: string }
  | { ok: false; reason: BookingFailureReason; correlationId: string };

export type HoldResult = { appointmentId: string; heldUntil: string };
export type ConfirmResult = { appointmentId: string; status: string };
export type RescheduleResult = { appointmentId: string; startsAt: string; endsAt: string };
export type CancelResult = { appointmentId: string; status: string };
export type CompleteResult = { appointmentId: string; status: string };
export type NoShowResult = { appointmentId: string; status: string };
export type PatientType = "new_patient" | "existing_patient";

/** Shared HTTP status mapping for the thin API routes -- kept here, next to the reasons it maps, rather than duplicated per route. */
export function httpStatusForBookingFailure(reason: BookingFailureReason): number {
  switch (reason) {
    case "unauthenticated":
      return 401;
    case "not_permitted":
      return 403;
    case "not_found":
      return 404;
    case "slot_conflict":
    case "not_an_active_hold":
    case "not_confirmed":
      return 409;
    case "invalid_request":
    default:
      return 400;
  }
}

/**
 * Maps a thrown Postgres error from one of the booking RPCs to a stable
 * reason. Matches on the RPC's own distinct RAISE EXCEPTION message text
 * (same style already used by create_business_with_owner's error paths) --
 * a genuine race (the exclusion-constraint conflict) is never surfaced
 * this way, since every RPC catches that internally and returns
 * conflict=true as ordinary data instead of raising.
 */
function mapRpcError(error: PostgrestError): BookingFailureReason {
  const message = error.message ?? "";
  if (message.includes("Not permitted")) return "not_permitted";
  if (message.includes("not found")) return "not_found";
  if (message.includes("not an active hold")) return "not_an_active_hold";
  if (message.includes("Only a confirmed appointment")) return "not_confirmed";
  return "invalid_request"; // covers "Invalid patient_type" and any other RPC validation error
}

function newCorrelationId(): string {
  return crypto.randomUUID();
}

export async function holdAppointmentSlot(
  supabase: Client,
  params: {
    businessId: string;
    serviceId: string;
    resourceId: string;
    startsAt: string;
    sourceChannel?: string;
    holdMinutes?: number;
    correlationId?: string;
    patientType?: PatientType;
    notes?: string;
  },
): Promise<BookingResult<HoldResult>> {
  const correlationId = params.correlationId ?? newCorrelationId();
  const { data, error } = await supabase.rpc("hold_appointment_slot", {
    p_business_id: params.businessId,
    p_service_id: params.serviceId,
    p_resource_id: params.resourceId,
    p_starts_at: params.startsAt,
    p_source_channel: params.sourceChannel ?? "website",
    p_hold_minutes: params.holdMinutes ?? 2,
    p_correlation_id: correlationId,
    p_patient_type: params.patientType,
    p_notes: params.notes,
  });

  if (error) return { ok: false, reason: mapRpcError(error), correlationId };
  const row = data?.[0];
  if (!row) return { ok: false, reason: "invalid_request", correlationId };
  if (row.conflict) return { ok: false, reason: "slot_conflict", correlationId: row.correlation_id };

  return {
    ok: true,
    value: { appointmentId: row.appointment_id!, heldUntil: row.held_until! },
    correlationId: row.correlation_id,
  };
}

export async function confirmAppointmentHold(
  supabase: Client,
  params: { appointmentId: string; contactId: string; correlationId?: string },
): Promise<BookingResult<ConfirmResult>> {
  const correlationId = params.correlationId ?? newCorrelationId();
  const { data, error } = await supabase.rpc("confirm_appointment_hold", {
    p_appointment_id: params.appointmentId,
    p_contact_id: params.contactId,
    p_correlation_id: correlationId,
  });

  if (error) return { ok: false, reason: mapRpcError(error), correlationId };
  const row = data?.[0];
  if (!row) return { ok: false, reason: "invalid_request", correlationId };

  return {
    ok: true,
    value: { appointmentId: row.appointment_id, status: row.status },
    correlationId: row.correlation_id,
  };
}

export async function requestAppointmentReschedule(
  supabase: Client,
  params: { appointmentId: string; newStartsAt: string; correlationId?: string },
): Promise<BookingResult<RescheduleResult>> {
  const correlationId = params.correlationId ?? newCorrelationId();
  const { data, error } = await supabase.rpc("request_appointment_reschedule", {
    p_appointment_id: params.appointmentId,
    p_new_starts_at: params.newStartsAt,
    p_correlation_id: correlationId,
  });

  if (error) return { ok: false, reason: mapRpcError(error), correlationId };
  const row = data?.[0];
  if (!row) return { ok: false, reason: "invalid_request", correlationId };
  if (row.conflict) return { ok: false, reason: "slot_conflict", correlationId: row.correlation_id };

  return {
    ok: true,
    value: { appointmentId: row.appointment_id!, startsAt: row.starts_at!, endsAt: row.ends_at! },
    correlationId: row.correlation_id,
  };
}

export async function cancelAppointment(
  supabase: Client,
  params: { appointmentId: string; reason?: string; correlationId?: string },
): Promise<BookingResult<CancelResult>> {
  const correlationId = params.correlationId ?? newCorrelationId();
  const { data, error } = await supabase.rpc("cancel_appointment", {
    p_appointment_id: params.appointmentId,
    p_reason: params.reason,
    p_correlation_id: correlationId,
  });

  if (error) return { ok: false, reason: mapRpcError(error), correlationId };
  const row = data?.[0];
  if (!row) return { ok: false, reason: "invalid_request", correlationId };

  return {
    ok: true,
    value: { appointmentId: row.appointment_id, status: row.status },
    correlationId: row.correlation_id,
  };
}

/**
 * T-008: the one real gap left by T-006 -- completion/no-show are
 * explicit staff actions in the Clinic Workspace, never inferred merely
 * because an appointment's scheduled time has passed (per
 * docs/appointment-ai/04-BOOKING-STATE-MACHINE.md).
 */
export async function markAppointmentCompleted(
  supabase: Client,
  params: { appointmentId: string; correlationId?: string },
): Promise<BookingResult<CompleteResult>> {
  const correlationId = params.correlationId ?? newCorrelationId();
  const { data, error } = await supabase.rpc("mark_appointment_completed", {
    p_appointment_id: params.appointmentId,
    p_correlation_id: correlationId,
  });

  if (error) return { ok: false, reason: mapRpcError(error), correlationId };
  const row = data?.[0];
  if (!row) return { ok: false, reason: "invalid_request", correlationId };

  return {
    ok: true,
    value: { appointmentId: row.appointment_id, status: row.status },
    correlationId: row.correlation_id,
  };
}

export async function markAppointmentNoShow(
  supabase: Client,
  params: { appointmentId: string; correlationId?: string },
): Promise<BookingResult<NoShowResult>> {
  const correlationId = params.correlationId ?? newCorrelationId();
  const { data, error } = await supabase.rpc("mark_appointment_no_show", {
    p_appointment_id: params.appointmentId,
    p_correlation_id: correlationId,
  });

  if (error) return { ok: false, reason: mapRpcError(error), correlationId };
  const row = data?.[0];
  if (!row) return { ok: false, reason: "invalid_request", correlationId };

  return {
    ok: true,
    value: { appointmentId: row.appointment_id, status: row.status },
    correlationId: row.correlation_id,
  };
}
