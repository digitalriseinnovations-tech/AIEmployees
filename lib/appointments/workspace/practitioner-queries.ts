import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAppointmentsInRange, type EnrichedAppointment } from "./queries";

type Client = SupabaseClient<Database>;

export type LinkedResource = { id: string; name: string; title: string | null; specialty: string | null };

/** Resolves the practitioner resource linked to the currently-signed-in user, if any -- the gate for showing "My Schedule" at all. */
export async function fetchLinkedResource(supabase: Client, businessId: string, userId: string): Promise<LinkedResource | null> {
  const { data } = await supabase
    .from("resources")
    .select("id, name, title, specialty")
    .eq("business_id", businessId)
    .eq("linked_user_id", userId)
    .eq("is_active", true)
    .maybeSingle();
  return data ?? null;
}

export type PractitionerAppointment = EnrichedAppointment & {
  wasRescheduled: boolean;
  isLate: boolean; // confirmed, but ends_at has already passed with no status set -- the same "never auto-complete" surface as the owner dashboard, framed here for the practitioner themselves.
};

export type PractitionerSchedule = {
  today: PractitionerAppointment[];
  upcoming: PractitionerAppointment[];
  nextAppointment: PractitionerAppointment | null;
  recentCancellations: { appointmentId: string; contactName: string | null; createdAt: string }[];
};

const REAL_STATUSES = ["confirmed", "completed", "cancelled", "no_show"];

/**
 * The practitioner's own view of their schedule -- reuses
 * fetchAppointmentsInRange (the one shared appointment-reading function
 * every other workspace surface already goes through) filtered to their
 * own resourceId, then layers on the badges/derivations that are specific
 * to "what does a practitioner, not a receptionist, need to see at a
 * glance": whether an appointment was ever rescheduled, and whether one
 * has run past its scheduled end without staff (or the practitioner
 * themselves) marking it completed/no-show yet.
 */
export async function fetchPractitionerSchedule(
  supabase: Client,
  businessId: string,
  resourceId: string,
  now: Date = new Date(),
): Promise<PractitionerSchedule> {
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const horizon = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

  const appointments = await fetchAppointmentsInRange(supabase, businessId, {
    from: startOfDay,
    to: horizon,
    resourceId,
    statuses: REAL_STATUSES,
  });

  const rescheduledAppointmentIds = await fetchRescheduledAppointmentIds(
    supabase,
    businessId,
    appointments.map((a) => a.id),
  );

  const enriched: PractitionerAppointment[] = appointments.map((a) => ({
    ...a,
    wasRescheduled: rescheduledAppointmentIds.has(a.id),
    isLate: a.status === "confirmed" && new Date(a.endsAt) < now,
  }));

  const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);
  const today = enriched.filter((a) => new Date(a.startsAt) < endOfDay);
  const upcoming = enriched.filter((a) => a.status === "confirmed" && new Date(a.startsAt) >= now);
  const nextAppointment = upcoming.length > 0 ? upcoming[0] : null;

  // Recent cancellations for THIS resource specifically -- a fresh lookup,
  // since a cancelled appointment's starts_at could be anywhere (past or
  // future) and so isn't reliably inside the 14-day forward window above.
  const { data: cancelledAppointments } = await supabase
    .from("appointments")
    .select("id")
    .eq("business_id", businessId)
    .eq("resource_id", resourceId)
    .eq("status", "cancelled");
  const cancelledIds = new Set((cancelledAppointments ?? []).map((a) => a.id));

  const { data: cancellationsRaw } = cancelledIds.size > 0
    ? await supabase
        .from("appointment_events")
        .select("appointment_id, created_at")
        .eq("business_id", businessId)
        .eq("event_type", "appointment.cancelled")
        .in("appointment_id", [...cancelledIds])
        .order("created_at", { ascending: false })
        .limit(5)
    : { data: [] as { appointment_id: string; created_at: string }[] };

  const contactNameByAppointmentId = new Map(enriched.map((a) => [a.id, a.contactName]));
  const recentCancellations = (cancellationsRaw ?? []).map((e) => ({
    appointmentId: e.appointment_id,
    contactName: contactNameByAppointmentId.get(e.appointment_id) ?? null,
    createdAt: e.created_at,
  }));

  return { today, upcoming, nextAppointment, recentCancellations };
}

async function fetchRescheduledAppointmentIds(supabase: Client, businessId: string, appointmentIds: string[]): Promise<Set<string>> {
  if (appointmentIds.length === 0) return new Set();
  const { data } = await supabase
    .from("appointment_events")
    .select("appointment_id")
    .eq("business_id", businessId)
    .eq("event_type", "appointment.rescheduled")
    .in("appointment_id", appointmentIds);
  return new Set((data ?? []).map((e) => e.appointment_id));
}
