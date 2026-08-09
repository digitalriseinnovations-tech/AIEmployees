import type { SupabaseClient, PostgrestError } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { PatientType } from "@/lib/appointments/booking";

type Client = SupabaseClient<Database>;

/**
 * Public-booking counterpart to lib/appointments/booking.ts's
 * BookingResult convention -- same discriminated-union shape, same
 * correlationId-on-both-branches contract, deliberately NOT the same type
 * (a different failure taxonomy applies here: "clinic_not_found" and
 * "invalid_token" have no equivalent in the staff-authenticated flow,
 * while "not_permitted" has no equivalent here -- there is no membership
 * to fail).
 *
 * Every function below takes an already-constructed Supabase client, same
 * as booking.ts -- in production this is always the service-role admin
 * client (lib/supabase/admin.ts), called from server-only code
 * (lib/appointments/actions/public-booking.ts), since the new
 * public_* RPCs these wrap have no grant to anon/authenticated at all (see
 * the migration comment in
 * supabase/migrations/20260806100002_public_booking_rpcs.sql). Accepting
 * the client as a parameter, rather than constructing one internally,
 * keeps this module testable with a real signed client in tests, exactly
 * like every other -internal.ts/booking module in this codebase.
 */
export type PublicBookingFailureReason =
  | "clinic_not_found"
  | "invalid_request"
  | "slot_conflict"
  | "not_found"
  | "invalid_token"
  | "not_an_active_hold"
  | "not_confirmed";

export type PublicBookingResult<T> =
  | { ok: true; value: T; correlationId: string }
  | { ok: false; reason: PublicBookingFailureReason; correlationId: string };

export type PublicHoldResult = { appointmentId: string; heldUntil: string; accessToken: string };
export type PublicConfirmResult = { appointmentId: string; status: string; contactId: string };
export type PublicRescheduleResult = { appointmentId: string; startsAt: string; endsAt: string };
export type PublicCancelResult = { appointmentId: string; status: string };
export type PublicAppointmentDetail = {
  appointmentId: string;
  businessId: string;
  status: string;
  startsAt: string;
  endsAt: string;
  serviceId: string;
  resourceId: string;
  patientType: string | null;
  notes: string | null;
};

function mapRpcError(error: PostgrestError): PublicBookingFailureReason {
  const message = error.message ?? "";
  if (message.includes("Unknown or inactive clinic")) return "clinic_not_found";
  if (message.includes("not found")) return "not_found";
  if (message.includes("Invalid or missing access token")) return "invalid_token";
  if (message.includes("not an active hold")) return "not_an_active_hold";
  if (message.includes("Only a confirmed appointment")) return "not_confirmed";
  return "invalid_request";
}

function newCorrelationId(): string {
  return crypto.randomUUID();
}

export async function publicHoldAppointmentSlot(
  supabase: Client,
  params: {
    businessId: string;
    serviceId: string;
    resourceId: string;
    startsAt: string;
    correlationId?: string;
    patientType?: PatientType;
    notes?: string;
  },
): Promise<PublicBookingResult<PublicHoldResult>> {
  const correlationId = params.correlationId ?? newCorrelationId();
  // p_hold_minutes was removed from the RPC (T-009.1 security fix): the
  // public hold window is a fixed 5 minutes, no longer a caller-supplied
  // value -- see supabase/migrations/20260809090000_harden_public_booking_rpcs.sql.
  const { data, error } = await supabase.rpc("public_hold_appointment_slot", {
    p_business_id: params.businessId,
    p_service_id: params.serviceId,
    p_resource_id: params.resourceId,
    p_starts_at: params.startsAt,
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
    value: { appointmentId: row.appointment_id!, heldUntil: row.held_until!, accessToken: row.access_token! },
    correlationId: row.correlation_id,
  };
}

export async function publicConfirmAppointmentHold(
  supabase: Client,
  params: {
    appointmentId: string;
    accessToken: string;
    contactName: string;
    contactEmail: string;
    contactPhone?: string;
    notes?: string;
    correlationId?: string;
  },
): Promise<PublicBookingResult<PublicConfirmResult>> {
  const correlationId = params.correlationId ?? newCorrelationId();
  const { data, error } = await supabase.rpc("public_confirm_appointment_hold", {
    p_appointment_id: params.appointmentId,
    p_access_token: params.accessToken,
    p_contact_name: params.contactName,
    p_contact_email: params.contactEmail,
    p_contact_phone: params.contactPhone,
    p_notes: params.notes,
    p_correlation_id: correlationId,
  });

  if (error) return { ok: false, reason: mapRpcError(error), correlationId };
  const row = data?.[0];
  if (!row) return { ok: false, reason: "invalid_request", correlationId };

  return {
    ok: true,
    value: { appointmentId: row.appointment_id, status: row.status, contactId: row.contact_id },
    correlationId: row.correlation_id,
  };
}

export async function publicRequestAppointmentReschedule(
  supabase: Client,
  params: { appointmentId: string; accessToken: string; newStartsAt: string; correlationId?: string },
): Promise<PublicBookingResult<PublicRescheduleResult>> {
  const correlationId = params.correlationId ?? newCorrelationId();
  const { data, error } = await supabase.rpc("public_request_appointment_reschedule", {
    p_appointment_id: params.appointmentId,
    p_access_token: params.accessToken,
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

export async function publicCancelAppointment(
  supabase: Client,
  params: { appointmentId: string; accessToken: string; reason?: string; correlationId?: string },
): Promise<PublicBookingResult<PublicCancelResult>> {
  const correlationId = params.correlationId ?? newCorrelationId();
  const { data, error } = await supabase.rpc("public_cancel_appointment_slot", {
    p_appointment_id: params.appointmentId,
    p_access_token: params.accessToken,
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
 * Token-gated read for the manage-your-booking page. Returns null for a
 * missing appointment OR a wrong/absent token -- the RPC itself returns
 * zero rows for both cases (see its comment), so a wrong token can never
 * be used to distinguish "does not exist" from "wrong token".
 */
export async function fetchPublicAppointmentByToken(
  supabase: Client,
  appointmentId: string,
  accessToken: string,
): Promise<PublicAppointmentDetail | null> {
  const { data } = await supabase.rpc("public_get_appointment_by_token", {
    p_appointment_id: appointmentId,
    p_access_token: accessToken,
  });
  const row = data?.[0];
  if (!row) return null;

  return {
    appointmentId: row.appointment_id,
    businessId: row.business_id,
    status: row.status,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    serviceId: row.service_id,
    resourceId: row.resource_id,
    patientType: row.patient_type,
    notes: row.notes,
  };
}
