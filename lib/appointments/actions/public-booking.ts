"use server";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AvailableSlot } from "@/lib/appointments/availability";
import { fetchPublicClinicConfig, type PublicClinicConfig } from "@/lib/appointments/public-booking-queries";
import type { PatientType } from "@/lib/appointments/booking";
import {
  publicHoldAppointmentSlot,
  publicConfirmAppointmentHold,
  publicRequestAppointmentReschedule,
  publicCancelAppointment,
  publicComputeAvailableSlots,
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
 *
 * The T-009.1/T-010 availability-revalidation and business-active-gating
 * safeguards now live inside lib/appointments/public-booking.ts itself
 * (publicHoldAppointmentSlot, publicRequestAppointmentReschedule,
 * publicComputeAvailableSlots) rather than here, so lib/appointments/
 * ai-core.ts's T-011-facing functions get the exact same guarantees
 * automatically instead of needing to duplicate this layer's checks.
 */

async function resolveOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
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
  return publicComputeAvailableSlots(createAdminClient(), {
    businessId: params.businessId,
    serviceId: params.serviceId,
    resourceId: params.resourceId,
    dateFrom: new Date(params.dateFrom),
    dateTo: new Date(params.dateTo),
  });
}

export type NextAvailablePerResource = { resourceId: string; nextAvailableAt: string | null };

const ANY_AVAILABLE_KEY = "any";
const NEXT_AVAILABLE_WINDOW_DAYS = 14;

/**
 * "Next available" for each practitioner card (T-013 Phase 5) -- reuses
 * the exact same real engine (publicComputeAvailableSlots ->
 * computeAvailableSlots) the datetime step already calls, just with a
 * wider date window (default 14 days, vs. the datetime step's single
 * selected day) so a practitioner whose next slot isn't today still shows
 * a real earliest time rather than nothing. One call per eligible
 * resource, plus one extra call with no resourceId filter for the "any
 * available" card (resourceId "any" in the result, matching
 * booking-flow.tsx's own ANY_AVAILABLE sentinel) -- never fabricated,
 * never derived by just taking the min of the per-resource results (which
 * would silently drift from what picking "Any available" at the datetime
 * step actually offers).
 */
export async function fetchNextAvailablePerResourceAction(params: {
  businessId: string;
  serviceId: string;
  resourceIds: string[];
}): Promise<NextAvailablePerResource[]> {
  const admin = createAdminClient();
  const now = new Date();
  const dateFrom = now;
  const dateTo = new Date(now.getTime() + NEXT_AVAILABLE_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  function earliestOf(slots: AvailableSlot[]): string | null {
    return slots.reduce<string | null>((min, s) => (min === null || s.startsAt < min ? s.startsAt : min), null);
  }

  const [anyEntry, ...perResourceEntries] = await Promise.all([
    publicComputeAvailableSlots(admin, { businessId: params.businessId, serviceId: params.serviceId, dateFrom, dateTo }).then(
      (slots) => ({ resourceId: ANY_AVAILABLE_KEY, nextAvailableAt: earliestOf(slots) }),
    ),
    ...params.resourceIds.map(async (resourceId) => {
      const slots = await publicComputeAvailableSlots(admin, {
        businessId: params.businessId,
        serviceId: params.serviceId,
        resourceId,
        dateFrom,
        dateTo,
      });
      return { resourceId, nextAvailableAt: earliestOf(slots) };
    }),
  ]);

  return [anyEntry, ...perResourceEntries];
}

export async function holdPublicAppointmentAction(params: {
  businessId: string;
  serviceId: string;
  resourceId: string;
  startsAt: string;
  patientType?: PatientType;
  notes?: string;
}): Promise<PublicBookingResult<PublicHoldResult>> {
  return publicHoldAppointmentSlot(createAdminClient(), params);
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
