import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchPublicClinicConfig, type PublicClinicConfig, type PublicService, type PublicResource } from "./public-booking-queries";
import type { AvailableSlot } from "./availability";
import type { PatientType } from "./booking";
import {
  publicHoldAppointmentSlot,
  publicConfirmAppointmentHold,
  publicRequestAppointmentReschedule,
  publicCancelAppointment,
  publicComputeAvailableSlots,
  fetchPublicAppointmentByToken,
  dispatchJobByCorrelation,
  type PublicBookingResult,
  type PublicConfirmResult,
  type PublicRescheduleResult,
  type PublicCancelResult,
  type PublicAppointmentDetail,
} from "./public-booking";

/**
 * AI Reception readiness layer (T-010).
 *
 * Every capability a future AI Receptionist (T-011) needs already exists
 * in this codebase -- this module does not add a single new capability,
 * it only re-exposes the ALREADY-BUILT, ALREADY-SECURITY-REVIEWED public
 * booking primitives (T-009, hardened in T-009.1) as seven clearly-named,
 * documented functions matching exactly the seven capabilities T-010 was
 * asked to prepare: book, reschedule, cancel, lookup an appointment, list
 * practitioners, list services, list available slots.
 *
 * T-011's whole job should be: define an LLM tool for each function below
 * (the JSDoc on each is written to double as that tool's description) and
 * wire a conversation loop around them. No booking logic, no availability
 * logic, no authorization logic should need to be written for T-011 --
 * it all already exists here, unchanged.
 *
 * Deliberately wraps the PUBLIC (unauthenticated, token-based) booking
 * primitives, not the staff-authenticated ones -- an AI Receptionist acts
 * on behalf of an anonymous website visitor or phone caller, exactly the
 * same trust boundary as the public booking widget itself (see T-009.1's
 * security review for what that boundary already guarantees: server-side
 * availability re-validation, tenant isolation, length-capped input, an
 * opaque per-appointment access token instead of a login). Every function
 * here uses the service-role admin client internally, the same reasoning
 * as lib/appointments/actions/public-booking.ts -- there is no user
 * session for an AI-driven conversation to be scoped to.
 */

/** Looks up a clinic's full public profile (name, description, hours, services, practitioners) by its public slug. Returns null for an unknown or inactive clinic -- never distinguishes the two. */
export async function lookupClinic(slug: string): Promise<PublicClinicConfig | null> {
  return fetchPublicClinicConfig(createAdminClient(), slug);
}

/** Lists the clinic's active, publicly bookable services. */
export async function listServices(businessSlug: string): Promise<PublicService[]> {
  const clinic = await fetchPublicClinicConfig(createAdminClient(), businessSlug);
  return clinic?.services ?? [];
}

/** Lists the clinic's active, publicly bookable practitioners, optionally narrowed to those who offer a specific service. */
export async function listPractitioners(businessSlug: string, serviceId?: string): Promise<PublicResource[]> {
  const clinic = await fetchPublicClinicConfig(createAdminClient(), businessSlug);
  if (!clinic) return [];
  if (!serviceId) return clinic.resources;
  const eligibleIds = new Set(clinic.resourceServiceLinks.filter((l) => l.serviceId === serviceId).map((l) => l.resourceId));
  return clinic.resources.filter((r) => eligibleIds.has(r.id));
}

/**
 * Real, server-computed available time slots for a service (optionally
 * narrowed to one practitioner; omit resourceId for "any available",
 * resolved deterministically -- earliest slot, then stable practitioner
 * ordering, per docs/appointment-ai/05-AVAILABILITY-ENGINE.md). Never an
 * AI-invented time: this is the exact same computeAvailableSlots the
 * public booking widget itself renders into slot buttons.
 */
export async function listAvailableSlots(params: {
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

export type BookAppointmentResult = PublicBookingResult<PublicConfirmResult & { accessToken: string }>;

/**
 * Books an appointment in one call: holds the exact slot (re-validated
 * server-side against real availability, per T-009.1) and immediately
 * confirms it with the given patient details. There is no separate
 * "hold" step exposed here -- unlike the progressive web widget (which
 * holds the instant a patient picks a time, before they've finished
 * typing their contact details, so the slot isn't lost mid-form), an AI
 * conversation typically already has every field by the time it decides
 * to book. If the confirm step fails after a successful hold, the hold
 * simply expires on its own a few minutes later (the same self-healing
 * behavior every hold already has) -- nothing needs to be explicitly
 * released.
 */
export async function bookAppointment(params: {
  businessId: string;
  serviceId: string;
  resourceId: string;
  startsAt: string;
  patientType?: PatientType;
  contactName: string;
  contactEmail: string;
  contactPhone?: string;
  notes?: string;
  /** Real request origin, for the confirmation email's manage link -- required, never defaulted, same discipline as every other origin-dependent send in this codebase (T-014.3). */
  origin: string;
}): Promise<BookAppointmentResult> {
  const admin = createAdminClient();
  const holdResult = await publicHoldAppointmentSlot(admin, {
    businessId: params.businessId,
    serviceId: params.serviceId,
    resourceId: params.resourceId,
    startsAt: params.startsAt,
    patientType: params.patientType,
  });
  if (!holdResult.ok) return holdResult;

  const confirmResult = await publicConfirmAppointmentHold(admin, {
    appointmentId: holdResult.value.appointmentId,
    accessToken: holdResult.value.accessToken,
    contactName: params.contactName,
    contactEmail: params.contactEmail,
    contactPhone: params.contactPhone,
    notes: params.notes,
  });
  // Never dispatch on a failed confirm -- only a real, DB-confirmed
  // appointment ever gets a confirmation email attempted.
  if (!confirmResult.ok) return confirmResult;

  await dispatchJobByCorrelation(admin, confirmResult.correlationId, params.origin);

  return {
    ok: true,
    value: { ...confirmResult.value, accessToken: holdResult.value.accessToken },
    correlationId: confirmResult.correlationId,
  };
}

/** Reschedules an existing appointment, authorized by its access token. The new time is re-validated against real availability server-side, same as the web widget. */
export async function rescheduleAppointment(params: {
  appointmentId: string;
  accessToken: string;
  newStartsAt: string;
  origin: string;
}): Promise<PublicBookingResult<PublicRescheduleResult>> {
  const admin = createAdminClient();
  const result = await publicRequestAppointmentReschedule(admin, params);
  if (result.ok) await dispatchJobByCorrelation(admin, result.correlationId, params.origin);
  return result;
}

/** Cancels a confirmed appointment, authorized by its access token. */
export async function cancelAppointment(params: {
  appointmentId: string;
  accessToken: string;
  reason?: string;
  origin: string;
}): Promise<PublicBookingResult<PublicCancelResult>> {
  const admin = createAdminClient();
  const result = await publicCancelAppointment(admin, params);
  if (result.ok) await dispatchJobByCorrelation(admin, result.correlationId, params.origin);
  return result;
}

/** Looks up an appointment's current details, authorized by its access token. Returns null for a wrong token or a nonexistent appointment -- never distinguishes the two. */
export async function lookupAppointment(appointmentId: string, accessToken: string): Promise<PublicAppointmentDetail | null> {
  return fetchPublicAppointmentByToken(createAdminClient(), appointmentId, accessToken);
}
