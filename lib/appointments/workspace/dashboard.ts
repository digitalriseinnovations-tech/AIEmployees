import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Period } from "./period";

type Client = SupabaseClient<Database>;

/**
 * Only these statuses count as a "real" appointment for every metric below
 * -- held/draft/expired/failed never became an actual booking, and
 * reschedule_requested/cancellation_requested are transient (this
 * project's own RPCs never leave a row resting in either state -- see
 * docs/appointment-ai/04-BOOKING-STATE-MACHINE.md). Per this task's
 * explicit rule: an appointment counts as completed/cancelled/no_show only
 * via that EXACT status, never inferred from the clock.
 */
export const REAL_BOOKING_STATUSES = ["confirmed", "completed", "cancelled", "no_show"];

export type DashboardKpis = {
  total: number;
  confirmed: number;
  completed: number;
  cancelled: number;
  rescheduled: number;
  noShow: number;
  newPatient: number;
  existingPatient: number;
  completionRate: number;
  cancellationRate: number;
  noShowRate: number;
};

export type DoctorPerformanceRow = {
  resourceId: string;
  resourceName: string;
  total: number;
  completed: number;
  cancelled: number;
  rescheduled: number;
  noShow: number;
  newPatients: number;
  existingPatients: number;
  mostBookedService: string | null;
  utilisationPercent: number | null;
};

export type TrendPoint = { date: string; total: number; completed: number; cancelled: number };

export type PatientSplit = { newPatient: number; existingPatient: number; unspecified: number };

export type TodayPanel = {
  todaysAppointments: number;
  completedToday: number;
  upcomingToday: number;
  cancelledToday: number;
  rescheduledToday: number;
  noShowToday: number;
  nextAppointment: { id: string; startsAt: string; resourceName: string; contactName: string | null } | null;
  doctorsWorkingToday: { resourceId: string; resourceName: string }[];
  appointmentsRequiringAttention: { id: string; startsAt: string; resourceName: string; contactName: string | null }[];
  recentCancellations: { id: string; appointmentId: string; createdAt: string; reason: string | null }[];
  recentReschedules: { id: string; appointmentId: string; createdAt: string }[];
  newPatientAppointmentsToday: { id: string; startsAt: string; resourceName: string; contactName: string | null }[];
};

export type DashboardInsights = {
  /** Real booking attempts (any status: held/expired/failed included) that reached a real outcome (confirmed/completed/cancelled/no_show) -- the booking funnel, distinct from completionRate (which only looks at real bookings' own outcomes). */
  conversionRate: number;
  upcomingCount: number;
  averageAppointmentsPerPractitioner: number;
  topPractitioner: { resourceId: string; resourceName: string; total: number } | null;
  /** Day-of-week (0=Sunday..6=Saturday, UTC -- same documented simplification as utilisationPercent) with the most appointments in the period. */
  busiestDayOfWeek: { dayOfWeek: number; count: number } | null;
  busiestService: { serviceId: string; serviceName: string; count: number } | null;
  /** Computed from real appointment history (has this contact ever booked before the period started), not the self-reported patient_type field -- see computePatientGrowth. */
  patientGrowth: { newPatients: number; returningPatients: number };
  averageBookingLeadTimeHours: number | null;
};

export type DashboardData = {
  kpis: DashboardKpis;
  doctorPerformance: DoctorPerformanceRow[];
  trend: TrendPoint[];
  patientSplit: PatientSplit;
  today: TodayPanel;
  insights: DashboardInsights;
};

type RawAppointmentRow = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  patient_type: string | null;
  resource_id: string;
  service_id: string;
  created_at: string;
  contact_id: string | null;
};

function rate(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}

function dayKeyUtc(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * The single reusable dashboard computation -- every number is derived
 * server-side from real rows in appointments/appointment_events/resources/
 * services, tenant-scoped by business_id. No hardcoded or simulated
 * metric anywhere in this function.
 */
export async function computeDashboard(
  supabase: Client,
  businessId: string,
  period: Period,
  filters: { resourceId?: string; serviceId?: string } = {},
  now: Date = new Date(),
): Promise<DashboardData> {
  let appointmentsQuery = supabase
    .from("appointments")
    .select("id, starts_at, ends_at, status, patient_type, resource_id, service_id, created_at, contact_id")
    .eq("business_id", businessId)
    .gte("starts_at", period.from.toISOString())
    .lt("starts_at", period.to.toISOString())
    .in("status", REAL_BOOKING_STATUSES);
  if (filters.resourceId) appointmentsQuery = appointmentsQuery.eq("resource_id", filters.resourceId);
  if (filters.serviceId) appointmentsQuery = appointmentsQuery.eq("service_id", filters.serviceId);
  const { data: appointmentsRaw } = await appointmentsQuery;
  const appointments: RawAppointmentRow[] = appointmentsRaw ?? [];

  const rescheduleEventsQuery = supabase
    .from("appointment_events")
    .select("id, appointment_id, created_at")
    .eq("business_id", businessId)
    .eq("event_type", "appointment.rescheduled")
    .gte("created_at", period.from.toISOString())
    .lt("created_at", period.to.toISOString());
  const { data: rescheduleEventsRaw } = await rescheduleEventsQuery;

  // Scope reschedule events to the same resource/service filters, if any,
  // by cross-referencing against the resource/service of the appointment
  // each event belongs to (a rescheduled appointment's CURRENT resource_id
  // may differ from its resource_id at the time of the reschedule, but a
  // resource is never reassigned by any RPC in this codebase, so this is
  // exact, not approximate).
  let rescheduleAppointmentIds = (rescheduleEventsRaw ?? []).map((e) => e.appointment_id);
  if ((filters.resourceId || filters.serviceId) && rescheduleAppointmentIds.length > 0) {
    let scopeQuery = supabase.from("appointments").select("id").eq("business_id", businessId).in("id", rescheduleAppointmentIds);
    if (filters.resourceId) scopeQuery = scopeQuery.eq("resource_id", filters.resourceId);
    if (filters.serviceId) scopeQuery = scopeQuery.eq("service_id", filters.serviceId);
    const { data: scoped } = await scopeQuery;
    rescheduleAppointmentIds = (scoped ?? []).map((a) => a.id);
  }

  const kpis: DashboardKpis = {
    total: appointments.length,
    confirmed: appointments.filter((a) => a.status === "confirmed").length,
    completed: appointments.filter((a) => a.status === "completed").length,
    cancelled: appointments.filter((a) => a.status === "cancelled").length,
    rescheduled: rescheduleAppointmentIds.length,
    noShow: appointments.filter((a) => a.status === "no_show").length,
    newPatient: appointments.filter((a) => a.patient_type === "new_patient").length,
    existingPatient: appointments.filter((a) => a.patient_type === "existing_patient").length,
    completionRate: rate(appointments.filter((a) => a.status === "completed").length, appointments.length),
    cancellationRate: rate(appointments.filter((a) => a.status === "cancelled").length, appointments.length),
    noShowRate: rate(appointments.filter((a) => a.status === "no_show").length, appointments.length),
  };

  const patientSplit: PatientSplit = {
    newPatient: kpis.newPatient,
    existingPatient: kpis.existingPatient,
    unspecified: appointments.length - kpis.newPatient - kpis.existingPatient,
  };

  const trendMap = new Map<string, TrendPoint>();
  for (const a of appointments) {
    const key = dayKeyUtc(a.starts_at);
    const point = trendMap.get(key) ?? { date: key, total: 0, completed: 0, cancelled: 0 };
    point.total += 1;
    if (a.status === "completed") point.completed += 1;
    if (a.status === "cancelled") point.cancelled += 1;
    trendMap.set(key, point);
  }
  const trend = [...trendMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  const doctorPerformance = await computeDoctorPerformance(supabase, businessId, period, appointments, rescheduleEventsRaw ?? []);
  const today = await computeTodayPanel(supabase, businessId, now);
  const insights = await computeInsights(supabase, businessId, period, filters, appointments, doctorPerformance, now);

  return { kpis, doctorPerformance, trend, patientSplit, today, insights };
}

async function computeInsights(
  supabase: Client,
  businessId: string,
  period: Period,
  filters: { resourceId?: string; serviceId?: string },
  appointments: RawAppointmentRow[],
  doctorPerformance: DoctorPerformanceRow[],
  now: Date,
): Promise<DashboardInsights> {
  // Conversion rate: every booking ATTEMPT scheduled in this period
  // (any status -- held/expired/failed included), vs. how many of those
  // reached a real outcome. Distinct from kpis.completionRate, which only
  // looks at the real bookings' own eventual status.
  let attemptsQuery = supabase
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .gte("starts_at", period.from.toISOString())
    .lt("starts_at", period.to.toISOString());
  if (filters.resourceId) attemptsQuery = attemptsQuery.eq("resource_id", filters.resourceId);
  if (filters.serviceId) attemptsQuery = attemptsQuery.eq("service_id", filters.serviceId);
  const { count: totalAttempts } = await attemptsQuery;
  const conversionRate = rate(appointments.length, totalAttempts ?? 0);

  const upcomingCount = appointments.filter((a) => a.status === "confirmed" && new Date(a.starts_at) >= now).length;

  const averageAppointmentsPerPractitioner = doctorPerformance.length > 0 ? appointments.length / doctorPerformance.length : 0;

  const topPractitioner = doctorPerformance.reduce<DoctorPerformanceRow | null>(
    (best, row) => (row.total > 0 && (!best || row.total > best.total) ? row : best),
    null,
  );

  const dayOfWeekCounts = new Map<number, number>();
  for (const a of appointments) {
    const day = new Date(a.starts_at).getUTCDay();
    dayOfWeekCounts.set(day, (dayOfWeekCounts.get(day) ?? 0) + 1);
  }
  let busiestDayOfWeek: DashboardInsights["busiestDayOfWeek"] = null;
  for (const [dayOfWeek, count] of dayOfWeekCounts) {
    if (!busiestDayOfWeek || count > busiestDayOfWeek.count) busiestDayOfWeek = { dayOfWeek, count };
  }

  const serviceCounts = new Map<string, number>();
  for (const a of appointments) serviceCounts.set(a.service_id, (serviceCounts.get(a.service_id) ?? 0) + 1);
  let busiestServiceId: string | null = null;
  let busiestServiceCount = 0;
  for (const [serviceId, count] of serviceCounts) {
    if (count > busiestServiceCount) {
      busiestServiceCount = count;
      busiestServiceId = serviceId;
    }
  }
  let busiestService: DashboardInsights["busiestService"] = null;
  if (busiestServiceId) {
    const { data: service } = await supabase.from("services").select("name").eq("id", busiestServiceId).maybeSingle();
    busiestService = { serviceId: busiestServiceId, serviceName: service?.name ?? "Unknown service", count: busiestServiceCount };
  }

  const patientGrowth = await computePatientGrowth(supabase, businessId, period, appointments);

  const leadTimes = appointments
    .map((a) => (new Date(a.starts_at).getTime() - new Date(a.created_at).getTime()) / (60 * 60 * 1000))
    .filter((hours) => hours >= 0);
  const averageBookingLeadTimeHours =
    leadTimes.length > 0 ? leadTimes.reduce((sum, h) => sum + h, 0) / leadTimes.length : null;

  return {
    conversionRate,
    upcomingCount,
    averageAppointmentsPerPractitioner,
    topPractitioner: topPractitioner
      ? { resourceId: topPractitioner.resourceId, resourceName: topPractitioner.resourceName, total: topPractitioner.total }
      : null,
    busiestDayOfWeek,
    busiestService,
    patientGrowth,
    averageBookingLeadTimeHours,
  };
}

/**
 * "New" vs "returning" here means something real and computed, not the
 * self-reported patient_type field a patient (or staff) picked at booking
 * time: for every distinct contact who appears in this period, did they
 * have ANY earlier real appointment (any REAL_BOOKING_STATUSES row) whose
 * starts_at precedes this period's start? If not, they are genuinely new
 * to the clinic as of this period; if so, they are returning.
 */
async function computePatientGrowth(
  supabase: Client,
  businessId: string,
  period: Period,
  appointments: RawAppointmentRow[],
): Promise<{ newPatients: number; returningPatients: number }> {
  const contactIds = [...new Set(appointments.map((a) => a.contact_id).filter((id): id is string => id !== null))];
  if (contactIds.length === 0) return { newPatients: 0, returningPatients: 0 };

  const { data: priorAppointments } = await supabase
    .from("appointments")
    .select("contact_id")
    .eq("business_id", businessId)
    .in("contact_id", contactIds)
    .in("status", REAL_BOOKING_STATUSES)
    .lt("starts_at", period.from.toISOString());
  const hadPriorAppointment = new Set((priorAppointments ?? []).map((a) => a.contact_id));

  let newPatients = 0;
  let returningPatients = 0;
  for (const contactId of contactIds) {
    if (hadPriorAppointment.has(contactId)) returningPatients += 1;
    else newPatients += 1;
  }
  return { newPatients, returningPatients };
}

async function computeDoctorPerformance(
  supabase: Client,
  businessId: string,
  period: Period,
  appointments: RawAppointmentRow[],
  rescheduleEvents: { appointment_id: string }[],
): Promise<DoctorPerformanceRow[]> {
  const { data: resources } = await supabase
    .from("resources")
    .select("id, name")
    .eq("business_id", businessId)
    .eq("is_active", true)
    .order("name");
  if (!resources || resources.length === 0) return [];

  const { data: services } = await supabase.from("services").select("id, name").eq("business_id", businessId);
  const serviceNameById = new Map((services ?? []).map((s) => [s.id, s.name]));

  const rescheduledAppointmentIdSet = new Set(rescheduleEvents.map((e) => e.appointment_id));
  const appointmentById = new Map(appointments.map((a) => [a.id, a]));

  const availableMinutesByResource = await computeAvailableMinutesByResource(
    supabase,
    businessId,
    resources.map((r) => r.id),
    period,
  );

  return resources.map((resource) => {
    const own = appointments.filter((a) => a.resource_id === resource.id);
    const rescheduledCount = [...rescheduledAppointmentIdSet].filter((id) => {
      const appt = appointmentById.get(id);
      return appt?.resource_id === resource.id;
    }).length;

    const serviceCounts = new Map<string, number>();
    for (const a of own) serviceCounts.set(a.service_id, (serviceCounts.get(a.service_id) ?? 0) + 1);
    let mostBookedServiceId: string | null = null;
    let maxCount = 0;
    for (const [serviceId, count] of serviceCounts) {
      if (count > maxCount) {
        maxCount = count;
        mostBookedServiceId = serviceId;
      }
    }

    const bookedMinutes = own
      .filter((a) => a.status === "confirmed" || a.status === "completed")
      .reduce((sum, a) => sum + (new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()) / 60000, 0);
    const availableMinutes = availableMinutesByResource.get(resource.id) ?? 0;

    return {
      resourceId: resource.id,
      resourceName: resource.name,
      total: own.length,
      completed: own.filter((a) => a.status === "completed").length,
      cancelled: own.filter((a) => a.status === "cancelled").length,
      rescheduled: rescheduledCount,
      noShow: own.filter((a) => a.status === "no_show").length,
      newPatients: own.filter((a) => a.patient_type === "new_patient").length,
      existingPatients: own.filter((a) => a.patient_type === "existing_patient").length,
      mostBookedService: mostBookedServiceId ? (serviceNameById.get(mostBookedServiceId) ?? null) : null,
      utilisationPercent: availableMinutes > 0 ? Math.round((bookedMinutes / availableMinutes) * 100) : null,
    };
  });
}

/**
 * Approximates each resource's available minutes across the period by
 * walking each day and summing its availability_rules for that
 * day-of-week. Day-of-week is determined in UTC, not the location's
 * timezone -- a deliberate, documented simplification for this secondary,
 * "where it can be calculated reliably" metric (per this task's own
 * hedged framing); the booking engine's own DST/timezone correctness
 * (docs/appointment-ai/05-AVAILABILITY-ENGINE.md) is unaffected, since
 * utilisation is not used for any booking decision.
 */
async function computeAvailableMinutesByResource(
  supabase: Client,
  businessId: string,
  resourceIds: string[],
  period: Period,
): Promise<Map<string, number>> {
  if (resourceIds.length === 0) return new Map();
  const { data: rules } = await supabase
    .from("availability_rules")
    .select("resource_id, day_of_week, start_time, end_time")
    .eq("business_id", businessId)
    .in("resource_id", resourceIds);

  const result = new Map<string, number>();
  const dayCount = Math.min(Math.round((period.to.getTime() - period.from.getTime()) / 86400000), 366);

  for (let i = 0; i < dayCount; i++) {
    const day = new Date(period.from.getTime() + i * 86400000);
    const dayOfWeek = day.getUTCDay();
    for (const rule of rules ?? []) {
      if (rule.day_of_week !== dayOfWeek) continue;
      const [startH, startM] = rule.start_time.split(":").map(Number);
      const [endH, endM] = rule.end_time.split(":").map(Number);
      const minutes = endH * 60 + endM - (startH * 60 + startM);
      result.set(rule.resource_id, (result.get(rule.resource_id) ?? 0) + minutes);
    }
  }
  return result;
}

async function computeTodayPanel(supabase: Client, businessId: string, now: Date): Promise<TodayPanel> {
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const endOfDay = new Date(startOfDay.getTime() + 86400000);

  const { data: todaysAppointmentsRaw } = await supabase
    .from("appointments")
    .select("id, starts_at, ends_at, status, patient_type, resource_id, contact_id")
    .eq("business_id", businessId)
    .gte("starts_at", startOfDay.toISOString())
    .lt("starts_at", endOfDay.toISOString())
    .in("status", REAL_BOOKING_STATUSES)
    .order("starts_at");
  const todaysAppointments = todaysAppointmentsRaw ?? [];

  const resourceIds = [...new Set(todaysAppointments.map((a) => a.resource_id))];
  const contactIds = [...new Set(todaysAppointments.map((a) => a.contact_id).filter((id): id is string => id !== null))];
  const [{ data: resources }, { data: contacts }] = await Promise.all([
    resourceIds.length > 0
      ? supabase.from("resources").select("id, name").in("id", resourceIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    contactIds.length > 0
      ? supabase.from("contacts").select("id, name").in("id", contactIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const resourceNameById = new Map((resources ?? []).map((r) => [r.id, r.name]));
  const contactNameById = new Map((contacts ?? []).map((c) => [c.id, c.name]));

  const toSummary = (a: (typeof todaysAppointments)[number]) => ({
    id: a.id,
    startsAt: a.starts_at,
    resourceName: resourceNameById.get(a.resource_id) ?? "Unknown resource",
    contactName: a.contact_id ? (contactNameById.get(a.contact_id) ?? null) : null,
  });

  const upcoming = todaysAppointments.filter((a) => a.status === "confirmed" && new Date(a.starts_at) >= now);
  const nextAppointment = upcoming.length > 0 ? toSummary(upcoming[0]) : null;

  // "Requiring attention": confirmed, scheduled time already passed, but
  // no explicit completed/no_show decision has been made yet -- exactly
  // the state this task's own architectural rule says must never be
  // auto-resolved by the clock.
  const requiringAttention = todaysAppointments.filter((a) => a.status === "confirmed" && new Date(a.ends_at) < now);

  const newPatientToday = todaysAppointments.filter((a) => a.patient_type === "new_patient");

  const { data: doctorsWorkingRaw } = await supabase
    .from("availability_rules")
    .select("resource_id")
    .eq("business_id", businessId)
    .eq("day_of_week", now.getUTCDay());
  const workingResourceIds = [...new Set((doctorsWorkingRaw ?? []).map((r) => r.resource_id))];
  const { data: workingResources } = workingResourceIds.length > 0
    ? await supabase.from("resources").select("id, name").in("id", workingResourceIds).eq("is_active", true)
    : { data: [] as { id: string; name: string }[] };

  const { data: recentCancellationsRaw } = await supabase
    .from("appointment_events")
    .select("id, appointment_id, created_at, reason")
    .eq("business_id", businessId)
    .eq("event_type", "appointment.cancelled")
    .order("created_at", { ascending: false })
    .limit(5);

  const { data: recentReschedulesRaw } = await supabase
    .from("appointment_events")
    .select("id, appointment_id, created_at")
    .eq("business_id", businessId)
    .eq("event_type", "appointment.rescheduled")
    .order("created_at", { ascending: false })
    .limit(5);

  // rescheduledToday is event-sourced (a reschedule happening today), not
  // status-based -- a rescheduled appointment ends up back at
  // status='confirmed', so it cannot be derived from todaysAppointments'
  // statuses the way completed/cancelled/no_show can.
  const { count: rescheduledTodayCount } = await supabase
    .from("appointment_events")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .eq("event_type", "appointment.rescheduled")
    .gte("created_at", startOfDay.toISOString())
    .lt("created_at", endOfDay.toISOString());

  return {
    todaysAppointments: todaysAppointments.length,
    completedToday: todaysAppointments.filter((a) => a.status === "completed").length,
    upcomingToday: upcoming.length,
    cancelledToday: todaysAppointments.filter((a) => a.status === "cancelled").length,
    rescheduledToday: rescheduledTodayCount ?? 0,
    noShowToday: todaysAppointments.filter((a) => a.status === "no_show").length,
    nextAppointment,
    doctorsWorkingToday: (workingResources ?? []).map((r) => ({ resourceId: r.id, resourceName: r.name })),
    appointmentsRequiringAttention: requiringAttention.map(toSummary),
    recentCancellations: (recentCancellationsRaw ?? []).map((e) => ({
      id: e.id,
      appointmentId: e.appointment_id,
      createdAt: e.created_at,
      reason: e.reason,
    })),
    recentReschedules: (recentReschedulesRaw ?? []).map((e) => ({
      id: e.id,
      appointmentId: e.appointment_id,
      createdAt: e.created_at,
    })),
    newPatientAppointmentsToday: newPatientToday.map(toSummary),
  };
}
