import type { SupabaseClient, PostgrestError } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { PatientType } from "@/lib/appointments/booking";
import { computeAvailableSlots, type AvailableSlot } from "@/lib/appointments/availability";
import { dispatchNotification } from "@/lib/notifications/dispatch";

type Client = SupabaseClient<Database>;

/**
 * The one real dispatch mechanism for every public_* booking write --
 * structured web booking (lib/appointments/actions/public-booking.ts) and
 * the AI Receptionist (lib/appointments/ai-core.ts's bookAppointment) both
 * call this exact function after a successful hold/confirm, rather than
 * each having its own copy (T-014.3: the AI path previously had none at
 * all, so a real AI-confirmed booking's confirmation email was created but
 * never sent). Looks the job up by the correlation_id THIS call's own RPC
 * returned, never "most recent pending for this appointment" -- so it can
 * never pick up and re-send a different, unrelated pending job, and a
 * second call with the same correlationId is a safe no-op once the job's
 * status has moved off 'pending' (dispatchNotification's own idempotency).
 */
export async function dispatchJobByCorrelation(admin: Client, correlationId: string, origin: string): Promise<void> {
  const { data: job } = await admin
    .from("notification_jobs")
    .select("id")
    .eq("correlation_id", correlationId)
    .eq("status", "pending")
    .maybeSingle();
  if (!job) return;

  await dispatchNotification(admin, job.id, { origin });
}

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

/**
 * T-009.1 security fix, T-010: moved to this shared module (rather than
 * living only in the Server Action layer) so EVERY caller of
 * publicHoldAppointmentSlot / publicRequestAppointmentReschedule gets
 * this guarantee automatically and it cannot be bypassed by calling this
 * lower layer directly -- which is exactly what lib/appointments/ai-core.ts
 * (T-010) now does. Neither public_hold_appointment_slot nor
 * public_request_appointment_reschedule independently re-check minimum
 * notice, booking horizon, or working hours -- like their staff-facing
 * counterparts, they only guarantee no double-booking (the exclusion
 * constraint), trusting the caller's startsAt to already be a real,
 * on-grid, in-hours slot. Re-runs the exact same, already-existing
 * computeAvailableSlots (no duplicated logic) for the single UTC calendar
 * day containing the requested instant, and requires an exact match. A
 * benign TOCTOU race between this check and the RPC's own insert is fine
 * and expected: the exclusion constraint remains the sole source of
 * truth for conflict-safety.
 */
async function isSlotActuallyAvailable(
  supabase: Client,
  params: { businessId: string; serviceId: string; resourceId: string; startsAt: string },
): Promise<boolean> {
  const target = new Date(params.startsAt);
  if (Number.isNaN(target.getTime())) return false;

  const dateFrom = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate()));
  const dateTo = new Date(dateFrom.getTime() + 24 * 60 * 60 * 1000);
  const slots = await computeAvailableSlots(supabase, {
    businessId: params.businessId,
    serviceId: params.serviceId,
    resourceId: params.resourceId,
    dateFrom,
    dateTo,
  });
  return slots.some((s) => s.resourceId === params.resourceId && s.startsAt === target.toISOString());
}

/**
 * The public-facing (business-active-gated) counterpart to
 * computeAvailableSlots, for surfaces that let a caller BROWSE
 * availability (the booking widget's slot picker, ai-core.ts's
 * listAvailableSlots) rather than act on an appointment that already
 * exists. computeAvailableSlots itself never checks businesses.status
 * (only service.is_active) -- deliberately not changed here, since the
 * authenticated staff workspace also calls it and must not be gated by
 * this public-only rule. Without this, a suspended business's real slot
 * data could still be queried by anyone who already knew its businessId,
 * even though /book/{slug} itself correctly refuses to render for that
 * business (T-009.1).
 */
export async function publicComputeAvailableSlots(
  supabase: Client,
  params: { businessId: string; serviceId: string; resourceId?: string; dateFrom: Date; dateTo: Date },
): Promise<AvailableSlot[]> {
  const { data: business } = await supabase.from("businesses").select("status").eq("id", params.businessId).maybeSingle();
  if (business?.status !== "active") return [];
  return computeAvailableSlots(supabase, params);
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

  // Cheap, specific pre-check for the common "this business id doesn't
  // exist or isn't active" case -- kept separate from
  // isSlotActuallyAvailable below so this returns the same accurate
  // clinic_not_found the RPC itself would, rather than the generic
  // slot_conflict a nonexistent business would otherwise fall into
  // (computeAvailableSlots has no way to distinguish "this business
  // doesn't exist" from "this business exists but has no open slots
  // today" -- both just come back as zero candidate slots).
  const { data: business } = await supabase.from("businesses").select("status").eq("id", params.businessId).maybeSingle();
  if (business?.status !== "active") {
    return { ok: false, reason: "clinic_not_found", correlationId };
  }

  // Beyond that, a service/resource that doesn't exist, isn't active, or
  // doesn't genuinely belong to this business (including a cross-tenant
  // mismatch) is caught here too, as slot_conflict rather than the RPC's
  // own more specific invalid_request -- this pre-check is deliberately
  // the BROADER "does this exact bookable combination have any genuine
  // availability right now", which structurally subsumes "does it even
  // exist together correctly" (a nonexistent/mismatched combination
  // trivially has zero availability). Safety is unaffected either way;
  // only the specific error code returned for that narrower edge case is
  // less granular than calling the RPC directly would give.
  if (!(await isSlotActuallyAvailable(supabase, params))) {
    return { ok: false, reason: "slot_conflict", correlationId };
  }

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

  // Resolve the appointment's own service/resource via the token first --
  // this doubles as the token check (a wrong or absent token means no
  // matching row here, exactly as public_get_appointment_by_token itself
  // would report), then requires the requested newStartsAt to be a real,
  // currently-open slot for that exact service/resource before ever
  // calling the reschedule RPC (T-009.1 / T-010, see isSlotActuallyAvailable).
  const { data: appointment } = await supabase
    .from("appointments")
    .select("business_id, service_id, resource_id, access_token")
    .eq("id", params.appointmentId)
    .maybeSingle();
  if (!appointment || appointment.access_token === null || appointment.access_token !== params.accessToken) {
    return { ok: false, reason: "invalid_token", correlationId };
  }
  const isValid = await isSlotActuallyAvailable(supabase, {
    businessId: appointment.business_id,
    serviceId: appointment.service_id,
    resourceId: appointment.resource_id,
    startsAt: params.newStartsAt,
  });
  if (!isValid) return { ok: false, reason: "slot_conflict", correlationId };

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
