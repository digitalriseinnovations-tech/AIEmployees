import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Period } from "./period";
import { REAL_BOOKING_STATUSES } from "./dashboard";

type Client = SupabaseClient<Database>;

export type WeekPoint = { weekStart: string; count: number };
export type MonthPoint = { month: string; count: number };

export type PractitionerAnalytics = {
  resourceId: string;
  resourceName: string;
  total: number;
  completed: number;
  cancelled: number;
  rescheduled: number;
  noShow: number;
  completionPercent: number;
  averageBookingsPerDay: number;
  upcomingToday: number;
  weeklyTrend: WeekPoint[];
  monthlyTrend: MonthPoint[];
};

function startOfIsoWeekUtc(d: Date): Date {
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const weekday = day.getUTCDay();
  const daysSinceMonday = (weekday + 6) % 7;
  return new Date(day.getTime() - daysSinceMonday * 86_400_000);
}

/**
 * The per-practitioner deep-dive behind "view details" on the dashboard's
 * practitioner performance table. Reuses the exact same
 * REAL_BOOKING_STATUSES definition as the owner dashboard (never a
 * separately-invented "what counts" rule), scoped to one resourceId.
 */
export async function computePractitionerAnalytics(
  supabase: Client,
  businessId: string,
  resourceId: string,
  period: Period,
  now: Date = new Date(),
): Promise<PractitionerAnalytics | null> {
  const { data: resource } = await supabase
    .from("resources")
    .select("id, name")
    .eq("id", resourceId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!resource) return null;

  const { data: appointmentsRaw } = await supabase
    .from("appointments")
    .select("id, starts_at, status")
    .eq("business_id", businessId)
    .eq("resource_id", resourceId)
    .gte("starts_at", period.from.toISOString())
    .lt("starts_at", period.to.toISOString())
    .in("status", REAL_BOOKING_STATUSES);
  const appointments = appointmentsRaw ?? [];

  const { data: rescheduleEvents } = await supabase
    .from("appointment_events")
    .select("appointment_id")
    .eq("business_id", businessId)
    .eq("event_type", "appointment.rescheduled")
    .gte("created_at", period.from.toISOString())
    .lt("created_at", period.to.toISOString());
  const appointmentIds = new Set(appointments.map((a) => a.id));
  const rescheduled = (rescheduleEvents ?? []).filter((e) => appointmentIds.has(e.appointment_id)).length;

  const completed = appointments.filter((a) => a.status === "completed").length;
  const cancelled = appointments.filter((a) => a.status === "cancelled").length;
  const noShow = appointments.filter((a) => a.status === "no_show").length;

  const days = Math.max(1, Math.round((period.to.getTime() - period.from.getTime()) / 86_400_000));

  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const endOfToday = new Date(startOfToday.getTime() + 86_400_000);
  const { count: upcomingTodayCount } = await supabase
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .eq("resource_id", resourceId)
    .eq("status", "confirmed")
    .gte("starts_at", now.toISOString())
    .lt("starts_at", endOfToday.toISOString());

  const weeklyTrend = await computeWeeklyTrend(supabase, businessId, resourceId, now);
  const monthlyTrend = await computeMonthlyTrend(supabase, businessId, resourceId, now);

  return {
    resourceId: resource.id,
    resourceName: resource.name,
    total: appointments.length,
    completed,
    cancelled,
    rescheduled,
    noShow,
    completionPercent: appointments.length > 0 ? Math.round((completed / appointments.length) * 100) : 0,
    averageBookingsPerDay: appointments.length / days,
    upcomingToday: upcomingTodayCount ?? 0,
    weeklyTrend,
    monthlyTrend,
  };
}

async function computeWeeklyTrend(supabase: Client, businessId: string, resourceId: string, now: Date): Promise<WeekPoint[]> {
  const weeks = 8;
  const currentWeekStart = startOfIsoWeekUtc(now);
  const rangeStart = new Date(currentWeekStart.getTime() - (weeks - 1) * 7 * 86_400_000);

  const { data } = await supabase
    .from("appointments")
    .select("starts_at")
    .eq("business_id", businessId)
    .eq("resource_id", resourceId)
    .in("status", REAL_BOOKING_STATUSES)
    .gte("starts_at", rangeStart.toISOString())
    .lt("starts_at", new Date(currentWeekStart.getTime() + 7 * 86_400_000).toISOString());

  const counts = new Map<string, number>();
  for (let i = 0; i < weeks; i++) {
    const weekStart = new Date(rangeStart.getTime() + i * 7 * 86_400_000);
    counts.set(weekStart.toISOString().slice(0, 10), 0);
  }
  for (const row of data ?? []) {
    const weekStart = startOfIsoWeekUtc(new Date(row.starts_at)).toISOString().slice(0, 10);
    if (counts.has(weekStart)) counts.set(weekStart, (counts.get(weekStart) ?? 0) + 1);
  }
  return [...counts.entries()].map(([weekStart, count]) => ({ weekStart, count })).sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

async function computeMonthlyTrend(supabase: Client, businessId: string, resourceId: string, now: Date): Promise<MonthPoint[]> {
  const months = 6;
  const currentMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rangeStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
  const rangeEnd = new Date(Date.UTC(currentMonthStart.getUTCFullYear(), currentMonthStart.getUTCMonth() + 1, 1));

  const { data } = await supabase
    .from("appointments")
    .select("starts_at")
    .eq("business_id", businessId)
    .eq("resource_id", resourceId)
    .in("status", REAL_BOOKING_STATUSES)
    .gte("starts_at", rangeStart.toISOString())
    .lt("starts_at", rangeEnd.toISOString());

  const counts = new Map<string, number>();
  for (let i = 0; i < months; i++) {
    const monthStart = new Date(Date.UTC(rangeStart.getUTCFullYear(), rangeStart.getUTCMonth() + i, 1));
    counts.set(monthStart.toISOString().slice(0, 7), 0);
  }
  for (const row of data ?? []) {
    const monthKey = row.starts_at.slice(0, 7);
    if (counts.has(monthKey)) counts.set(monthKey, (counts.get(monthKey) ?? 0) + 1);
  }
  return [...counts.entries()].map(([month, count]) => ({ month, count })).sort((a, b) => a.month.localeCompare(b.month));
}
