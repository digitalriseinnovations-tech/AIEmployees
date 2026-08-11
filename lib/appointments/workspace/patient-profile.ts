import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { REAL_BOOKING_STATUSES } from "./dashboard";

type Client = SupabaseClient<Database>;

export type AppointmentSummary = { id: string; startsAt: string; serviceName: string; resourceName: string };

export type PatientProfile = {
  contactId: string;
  name: string;
  email: string | null;
  phone: string | null;
  /** More than one real appointment ever -- see the T-010 report for why this is a real computed fact, not the self-reported patient_type on any single appointment. */
  isReturningPatient: boolean;
  lastAppointment: AppointmentSummary | null;
  nextAppointment: AppointmentSummary | null;
  totalAppointments: number;
  cancelledCount: number;
  noShowCount: number;
  preferredPractitioner: { resourceId: string; resourceName: string } | null;
  preferredService: { serviceId: string; serviceName: string } | null;
};

/**
 * No new stored columns -- every field here is derived, at read time, from
 * the contact's real appointment history, the same "compute from real
 * rows rather than add a parallel denormalized field that can drift"
 * principle already used for business hours (T-009) and patient growth
 * (T-010's dashboard insights). Explicitly no medical history, diagnosis,
 * insurance, or prescription data anywhere in this module or its
 * underlying table -- contacts has no columns for any of that.
 */
export async function fetchPatientProfile(supabase: Client, businessId: string, contactId: string): Promise<PatientProfile | null> {
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, name, email, phone")
    .eq("id", contactId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!contact) return null;

  const { data: appointmentsRaw } = await supabase
    .from("appointments")
    .select("id, starts_at, status, resource_id, service_id")
    .eq("business_id", businessId)
    .eq("contact_id", contactId)
    .in("status", REAL_BOOKING_STATUSES)
    .order("starts_at");
  const appointments = appointmentsRaw ?? [];

  const resourceIds = [...new Set(appointments.map((a) => a.resource_id))];
  const serviceIds = [...new Set(appointments.map((a) => a.service_id))];
  const [{ data: resources }, { data: services }] = await Promise.all([
    resourceIds.length > 0
      ? supabase.from("resources").select("id, name").in("id", resourceIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    serviceIds.length > 0
      ? supabase.from("services").select("id, name").in("id", serviceIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const resourceNameById = new Map((resources ?? []).map((r) => [r.id, r.name]));
  const serviceNameById = new Map((services ?? []).map((s) => [s.id, s.name]));

  const toSummary = (a: (typeof appointments)[number]): AppointmentSummary => ({
    id: a.id,
    startsAt: a.starts_at,
    serviceName: serviceNameById.get(a.service_id) ?? "Unknown service",
    resourceName: resourceNameById.get(a.resource_id) ?? "Unknown resource",
  });

  const now = new Date();
  const past = appointments.filter((a) => new Date(a.starts_at) <= now);
  const upcoming = appointments.filter((a) => a.status === "confirmed" && new Date(a.starts_at) > now);

  const resourceCounts = new Map<string, number>();
  const serviceCounts = new Map<string, number>();
  for (const a of appointments) {
    resourceCounts.set(a.resource_id, (resourceCounts.get(a.resource_id) ?? 0) + 1);
    serviceCounts.set(a.service_id, (serviceCounts.get(a.service_id) ?? 0) + 1);
  }
  const mode = (counts: Map<string, number>): string | null => {
    let bestId: string | null = null;
    let bestCount = 0;
    for (const [id, count] of counts) {
      if (count > bestCount) {
        bestCount = count;
        bestId = id;
      }
    }
    return bestId;
  };
  const preferredResourceId = mode(resourceCounts);
  const preferredServiceId = mode(serviceCounts);

  return {
    contactId: contact.id,
    name: contact.name,
    email: contact.email,
    phone: contact.phone,
    isReturningPatient: appointments.length > 1,
    lastAppointment: past.length > 0 ? toSummary(past[past.length - 1]) : null,
    nextAppointment: upcoming.length > 0 ? toSummary(upcoming[0]) : null,
    totalAppointments: appointments.length,
    cancelledCount: appointments.filter((a) => a.status === "cancelled").length,
    noShowCount: appointments.filter((a) => a.status === "no_show").length,
    preferredPractitioner: preferredResourceId
      ? { resourceId: preferredResourceId, resourceName: resourceNameById.get(preferredResourceId) ?? "Unknown resource" }
      : null,
    preferredService: preferredServiceId
      ? { serviceId: preferredServiceId, serviceName: serviceNameById.get(preferredServiceId) ?? "Unknown service" }
      : null,
  };
}
