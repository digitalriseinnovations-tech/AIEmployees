"use server";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeAvailableSlots, type AvailableSlot } from "@/lib/appointments/availability";
import { fetchPublicClinicConfig, type PublicClinicConfig } from "@/lib/appointments/public-booking-queries";
import type { PatientType } from "@/lib/appointments/booking";
import {
  publicHoldAppointmentSlot,
  publicConfirmAppointmentHold,
  publicRequestAppointmentReschedule,
  publicCancelAppointment,
  fetchPublicAppointmentByToken,
  type PublicBookingResult,
  type PublicHoldResult,
  type PublicConfirmResult,
  type PublicRescheduleResult,
  type PublicCancelResult,
  type PublicAppointmentDetail,
} from "@/lib/appointments/public-booking";
import { dispatchNotification } from "@/lib/notifications/dispatch";

/**
 * Every action in this file is intentionally reachable with NO session at
 * all -- this is the public booking surface (docs: "a real clinic
 * receptionist... a real patient"). None of them call requireUser() or
 * resolve a caller's own business; every one of the new public_* RPCs they
 * wrap independently re-validates business-active-ness or the access
 * token itself, so this layer's only job is: resolve the server-only
 * admin client (never sent to the browser), forward parameters, and -- on
 * a successful confirm/reschedule/cancel -- dispatch the real
 * confirmation/reschedule/cancellation email for the notification_jobs
 * row that same call just created.
 */

async function resolveOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * T-009.1 security fix: neither public_hold_appointment_slot nor
 * public_request_appointment_reschedule independently re-check minimum
 * notice, booking horizon, or working hours -- like their staff-facing
 * counterparts, they only guarantee no double-booking (the exclusion
 * constraint), trusting the caller's startsAt to already be a real,
 * on-grid, in-hours slot. For the STAFF flow that's an accepted trade-off
 * (a trusted, authenticated business member). For a public, unauthenticated
 * caller it is not: a crafted request to the Server Action (reachable
 * directly, not only through the rendered UI) could otherwise hold or
 * reschedule to an arbitrary past/far-future/out-of-hours instant.
 *
 * This re-runs the exact same, already-existing computeAvailableSlots
 * (no duplicated logic) for the single UTC calendar day containing the
 * requested instant, and requires an exact match -- the same function the
 * booking UI itself used to render the slot the caller claims to be
 * picking. A benign TOCTOU race between this check and the RPC's own
 * insert is fine and expected: the exclusion constraint remains the sole
 * source of truth for conflict-safety, exactly as documented on
 * computeAvailableSlots itself ("this function's job is only to offer
 * plausible candidates").
 */
async function isSlotActuallyAvailable(
  admin: ReturnType<typeof createAdminClient>,
  params: { businessId: string; serviceId: string; resourceId: string; startsAt: string },
): Promise<boolean> {
  const target = new Date(params.startsAt);
  if (Number.isNaN(target.getTime())) return false;

  const dateFrom = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate()));
  const dateTo = new Date(dateFrom.getTime() + 24 * 60 * 60 * 1000);
  const slots = await computeAvailableSlots(admin, {
    businessId: params.businessId,
    serviceId: params.serviceId,
    resourceId: params.resourceId,
    dateFrom,
    dateTo,
  });
  return slots.some((s) => s.resourceId === params.resourceId && s.startsAt === target.toISOString());
}

async function isBusinessActive(admin: ReturnType<typeof createAdminClient>, businessId: string): Promise<boolean> {
  const { data } = await admin.from("businesses").select("status").eq("id", businessId).maybeSingle();
  return data?.status === "active";
}

export async function fetchPublicClinicConfigAction(slug: string): Promise<PublicClinicConfig | null> {
  return fetchPublicClinicConfig(createAdminClient(), slug);
}

export async function fetchPublicAvailabilityAction(params: {
  businessId: string;
  serviceId: string;
  resourceId?: string;
  dateFrom: string;
  dateTo: string;
}): Promise<AvailableSlot[]> {
  const admin = createAdminClient();
  // T-009.1 security fix: computeAvailableSlots itself never checks
  // businesses.status (it only checks service/resource is_active) -- a
  // suspended clinic's businessId, if already known, could otherwise still
  // be queried for real slot data even though its /book/{slug} page
  // correctly refuses to render at all. Scoped here rather than inside
  // computeAvailableSlots, which the authenticated staff workspace also
  // calls and must not be changed for this public-only review.
  if (!(await isBusinessActive(admin, params.businessId))) return [];
  return computeAvailableSlots(admin, {
    businessId: params.businessId,
    serviceId: params.serviceId,
    resourceId: params.resourceId,
    dateFrom: new Date(params.dateFrom),
    dateTo: new Date(params.dateTo),
  });
}

export async function holdPublicAppointmentAction(params: {
  businessId: string;
  serviceId: string;
  resourceId: string;
  startsAt: string;
  patientType?: PatientType;
  notes?: string;
}): Promise<PublicBookingResult<PublicHoldResult>> {
  const admin = createAdminClient();
  if (!(await isSlotActuallyAvailable(admin, params))) {
    return { ok: false, reason: "slot_conflict", correlationId: crypto.randomUUID() };
  }
  return publicHoldAppointmentSlot(admin, params);
}

export async function confirmPublicAppointmentAction(params: {
  appointmentId: string;
  accessToken: string;
  contactName: string;
  contactEmail: string;
  contactPhone?: string;
  notes?: string;
}): Promise<PublicBookingResult<PublicConfirmResult>> {
  const admin = createAdminClient();
  const result = await publicConfirmAppointmentHold(admin, params);
  if (result.ok) await dispatchJobByCorrelation(admin, result.correlationId);
  return result;
}

export async function reschedulePublicAppointmentAction(params: {
  appointmentId: string;
  accessToken: string;
  newStartsAt: string;
}): Promise<PublicBookingResult<PublicRescheduleResult>> {
  const admin = createAdminClient();

  // T-009.1 security fix: resolve the appointment's own service/resource
  // via the token first (this doubles as the token check -- a wrong or
  // absent token returns null here, exactly as public_get_appointment_by_token
  // itself would), then require the requested newStartsAt to be a real,
  // currently-open slot for that exact service/resource before ever
  // calling the reschedule RPC. See isSlotActuallyAvailable above.
  const appointment = await fetchPublicAppointmentByToken(admin, params.appointmentId, params.accessToken);
  if (!appointment) {
    return { ok: false, reason: "invalid_token", correlationId: crypto.randomUUID() };
  }
  const isValid = await isSlotActuallyAvailable(admin, {
    businessId: appointment.businessId,
    serviceId: appointment.serviceId,
    resourceId: appointment.resourceId,
    startsAt: params.newStartsAt,
  });
  if (!isValid) {
    return { ok: false, reason: "slot_conflict", correlationId: crypto.randomUUID() };
  }

  const result = await publicRequestAppointmentReschedule(admin, params);
  if (result.ok) await dispatchJobByCorrelation(admin, result.correlationId);
  return result;
}

export async function cancelPublicAppointmentAction(params: {
  appointmentId: string;
  accessToken: string;
  reason?: string;
}): Promise<PublicBookingResult<PublicCancelResult>> {
  const admin = createAdminClient();
  const result = await publicCancelAppointment(admin, params);
  if (result.ok) await dispatchJobByCorrelation(admin, result.correlationId);
  return result;
}

export async function fetchPublicAppointmentAction(
  appointmentId: string,
  accessToken: string,
): Promise<PublicAppointmentDetail | null> {
  return fetchPublicAppointmentByToken(createAdminClient(), appointmentId, accessToken);
}

/**
 * Each public_* write RPC creates at most one notification_jobs row per
 * call, tagged with the SAME correlation_id it returns -- looking the job
 * up by that exact id (rather than "most recent pending for this
 * appointment") means this can never accidentally pick up and re-send a
 * different, unrelated pending job for the same appointment.
 */
async function dispatchJobByCorrelation(admin: ReturnType<typeof createAdminClient>, correlationId: string) {
  const { data: job } = await admin
    .from("notification_jobs")
    .select("id")
    .eq("correlation_id", correlationId)
    .eq("status", "pending")
    .maybeSingle();
  if (!job) return;

  const origin = await resolveOrigin();
  await dispatchNotification(admin, job.id, { origin });
}
