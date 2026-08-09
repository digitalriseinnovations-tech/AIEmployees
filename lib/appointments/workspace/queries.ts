import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

export type EnrichedAppointment = {
  id: string;
  startsAt: string;
  endsAt: string;
  status: string;
  patientType: string | null;
  notes: string | null;
  sourceChannel: string;
  resourceId: string;
  resourceName: string;
  serviceId: string;
  serviceName: string;
  serviceDurationMinutes: number;
  contactId: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
};

/**
 * Every workspace surface (calendar, list, dashboard's "requiring
 * attention"/"recent" panels) reads through this one function -- never a
 * separate ad hoc query per page -- so "what counts as an appointment
 * worth showing" and "how names get resolved" stay defined in exactly one
 * place. Uses separate queries + client-side joining rather than a
 * PostgREST embedded join, matching the same deliberate convention
 * lib/auth/tenant-context-internal.ts already established (simpler to
 * reason about than relying on embedding-direction type inference).
 *
 * Read-only, RLS-scoped -- pass an authenticated client, business_id is
 * still redundantly filtered explicitly (defense in depth, matching every
 * other query in this codebase).
 */
export async function fetchAppointmentsInRange(
  supabase: Client,
  businessId: string,
  params: {
    from: Date;
    to: Date;
    resourceId?: string;
    serviceId?: string;
    statuses?: string[];
    search?: string;
  },
): Promise<EnrichedAppointment[]> {
  let query = supabase
    .from("appointments")
    .select("id, starts_at, ends_at, status, patient_type, notes, source_channel, resource_id, service_id, contact_id")
    .eq("business_id", businessId)
    .gte("starts_at", params.from.toISOString())
    .lt("starts_at", params.to.toISOString())
    .order("starts_at");

  if (params.resourceId) query = query.eq("resource_id", params.resourceId);
  if (params.serviceId) query = query.eq("service_id", params.serviceId);
  if (params.statuses && params.statuses.length > 0) query = query.in("status", params.statuses);

  const { data: appointments } = await query;
  if (!appointments || appointments.length === 0) return [];

  const resourceIds = [...new Set(appointments.map((a) => a.resource_id))];
  const serviceIds = [...new Set(appointments.map((a) => a.service_id))];
  const contactIds = [...new Set(appointments.map((a) => a.contact_id).filter((id): id is string => id !== null))];

  const [{ data: resources }, { data: services }, { data: contacts }] = await Promise.all([
    supabase.from("resources").select("id, name").in("id", resourceIds),
    supabase.from("services").select("id, name, duration_minutes").in("id", serviceIds),
    contactIds.length > 0
      ? supabase.from("contacts").select("id, name, email, phone").in("id", contactIds)
      : Promise.resolve({ data: [] as { id: string; name: string; email: string | null; phone: string | null }[] }),
  ]);

  const resourceById = new Map((resources ?? []).map((r) => [r.id, r]));
  const serviceById = new Map((services ?? []).map((s) => [s.id, s]));
  const contactById = new Map((contacts ?? []).map((c) => [c.id, c]));

  let enriched: EnrichedAppointment[] = appointments.map((a) => {
    const resource = resourceById.get(a.resource_id);
    const service = serviceById.get(a.service_id);
    const contact = a.contact_id ? contactById.get(a.contact_id) : undefined;
    return {
      id: a.id,
      startsAt: a.starts_at,
      endsAt: a.ends_at,
      status: a.status,
      patientType: a.patient_type,
      notes: a.notes,
      sourceChannel: a.source_channel,
      resourceId: a.resource_id,
      resourceName: resource?.name ?? "Unknown resource",
      serviceId: a.service_id,
      serviceName: service?.name ?? "Unknown service",
      serviceDurationMinutes: service?.duration_minutes ?? 0,
      contactId: a.contact_id,
      contactName: contact?.name ?? null,
      contactEmail: contact?.email ?? null,
      contactPhone: contact?.phone ?? null,
    };
  });

  if (params.search && params.search.trim().length > 0) {
    const needle = params.search.trim().toLowerCase();
    enriched = enriched.filter(
      (a) =>
        a.contactName?.toLowerCase().includes(needle) ||
        a.contactEmail?.toLowerCase().includes(needle) ||
        a.contactPhone?.toLowerCase().includes(needle) ||
        a.resourceName.toLowerCase().includes(needle) ||
        a.serviceName.toLowerCase().includes(needle) ||
        a.notes?.toLowerCase().includes(needle),
    );
  }

  return enriched;
}

export type AppointmentEventRow = {
  id: string;
  eventType: string;
  actorType: string;
  previousStartsAt: string | null;
  previousEndsAt: string | null;
  reason: string | null;
  createdAt: string;
};

export type NotificationJobRow = {
  id: string;
  notificationType: string;
  channel: string;
  status: string;
  attemptCount: number;
  sentAt: string | null;
  createdAt: string;
};

export type AppointmentDetail = EnrichedAppointment & {
  events: AppointmentEventRow[];
  notifications: NotificationJobRow[];
};

/** Full detail for the appointment drawer: the appointment itself, its full event timeline, and its notification jobs. */
export async function fetchAppointmentDetail(
  supabase: Client,
  businessId: string,
  appointmentId: string,
): Promise<AppointmentDetail | null> {
  const { data: appointment } = await supabase
    .from("appointments")
    .select("id, starts_at, ends_at, status, patient_type, notes, source_channel, resource_id, service_id, contact_id")
    .eq("id", appointmentId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!appointment) return null;

  const [{ data: resource }, { data: service }, contactResult, { data: events }, { data: notifications }] =
    await Promise.all([
      supabase.from("resources").select("name").eq("id", appointment.resource_id).maybeSingle(),
      supabase.from("services").select("name, duration_minutes").eq("id", appointment.service_id).maybeSingle(),
      appointment.contact_id
        ? supabase.from("contacts").select("name, email, phone").eq("id", appointment.contact_id).maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from("appointment_events")
        .select("id, event_type, actor_type, previous_starts_at, previous_ends_at, reason, created_at")
        .eq("business_id", businessId)
        .eq("appointment_id", appointmentId)
        .order("created_at"),
      supabase
        .from("notification_jobs")
        .select("id, notification_type, channel, status, attempt_count, sent_at, created_at")
        .eq("business_id", businessId)
        .eq("appointment_id", appointmentId)
        .order("created_at"),
    ]);

  const contact = contactResult.data;

  return {
    id: appointment.id,
    startsAt: appointment.starts_at,
    endsAt: appointment.ends_at,
    status: appointment.status,
    patientType: appointment.patient_type,
    notes: appointment.notes,
    sourceChannel: appointment.source_channel,
    resourceId: appointment.resource_id,
    resourceName: resource?.name ?? "Unknown resource",
    serviceId: appointment.service_id,
    serviceName: service?.name ?? "Unknown service",
    serviceDurationMinutes: service?.duration_minutes ?? 0,
    contactId: appointment.contact_id,
    contactName: contact?.name ?? null,
    contactEmail: contact?.email ?? null,
    contactPhone: contact?.phone ?? null,
    events: (events ?? []).map((e) => ({
      id: e.id,
      eventType: e.event_type,
      actorType: e.actor_type,
      previousStartsAt: e.previous_starts_at,
      previousEndsAt: e.previous_ends_at,
      reason: e.reason,
      createdAt: e.created_at,
    })),
    notifications: (notifications ?? []).map((n) => ({
      id: n.id,
      notificationType: n.notification_type,
      channel: n.channel,
      status: n.status,
      attemptCount: n.attempt_count,
      sentAt: n.sent_at,
      createdAt: n.created_at,
    })),
  };
}
