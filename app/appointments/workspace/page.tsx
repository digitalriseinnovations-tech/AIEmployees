import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { resolvePeriod, type PeriodPreset } from "@/lib/appointments/workspace/period";
import { computeDashboard } from "@/lib/appointments/workspace/dashboard";
import { fetchAppointmentsInRange } from "@/lib/appointments/workspace/queries";
import { fetchBusinessTimeZone } from "@/lib/appointments/workspace/business-time-zone";
import { DAY_LABELS } from "@/lib/appointments/day-labels";
import { DashboardFilters } from "./dashboard-filters";
import { TrendChart } from "./trend-chart";
import { StatusBadge } from "./status-badge";
import { Card, KpiCard, SectionHeader, EmptyState, LinkButton } from "../_components/ui";
import { CalendarIcon, MyScheduleIcon, AvailabilityIcon, CloseIcon, PatientsIcon } from "../_components/icons";

type SearchParams = {
  period?: string;
  from?: string;
  to?: string;
  resourceId?: string;
  serviceId?: string;
};

const VALID_PRESETS: PeriodPreset[] = ["today", "yesterday", "this_week", "last_week", "this_month", "last_month", "custom"];

function isPreset(v: string | undefined): v is PeriodPreset {
  return !!v && (VALID_PRESETS as string[]).includes(v);
}

function formatTime(iso: string, timeZone: string) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
}

function formatPercent(n: number) {
  return `${Math.round(n * 100)}%`;
}

function formatLeadTime(hours: number): string {
  if (hours < 48) return `${Math.round(hours)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();
  const now = new Date();

  const preset = isPreset(params.period) ? params.period : "today";
  const period = resolvePeriod(preset, params.from && params.to ? { from: params.from, to: params.to } : undefined);

  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data: resources }, { data: services }, dashboard, todaysAppointments, timeZone, profile] = await Promise.all([
    supabase.from("resources").select("id, name").eq("business_id", business.businessId).eq("is_active", true).order("name"),
    supabase.from("services").select("id, name").eq("business_id", business.businessId).eq("is_active", true).order("name"),
    computeDashboard(supabase, business.businessId, period, { resourceId: params.resourceId, serviceId: params.serviceId }),
    fetchAppointmentsInRange(supabase, business.businessId, { from: startOfToday, to: endOfToday, statuses: ["confirmed", "completed", "cancelled", "no_show"] }),
    fetchBusinessTimeZone(supabase, business.businessId),
    user ? supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  const { kpis, doctorPerformance, trend, patientSplit, today, insights } = dashboard;
  const firstName = profile?.data?.full_name?.trim().split(" ")[0] || null;

  const cancelledOrNoShowToday = today.cancelledToday + today.noShowToday;
  const heroCards = [
    { label: "Appointments today", value: today.todaysAppointments, tone: "accent" as const, icon: <CalendarIcon className="h-4 w-4" /> },
    { label: "Upcoming today", value: today.upcomingToday, tone: "info" as const, icon: <MyScheduleIcon className="h-4 w-4" /> },
    { label: "Completed today", value: today.completedToday, tone: "positive" as const, icon: <AvailabilityIcon className="h-4 w-4" /> },
    {
      label: "Cancelled / no-show",
      value: cancelledOrNoShowToday,
      tone: cancelledOrNoShowToday > 0 ? ("warm" as const) : ("default" as const),
      icon: <CloseIcon className="h-4 w-4" />,
    },
    { label: "New patients today", value: today.newPatientAppointmentsToday.length, tone: "violet" as const, icon: <PatientsIcon className="h-4 w-4" /> },
  ];

  // A single point can't draw a trend line at all, and an all-zero period is
  // the sparsest case there is -- both used to fall through to the real
  // (near-empty) chart because the old check only looked at density across
  // >=7-day windows. Found live during the T-011.5 polish pass: Overview
  // defaults to the "today" period, so this was the *default* view.
  const nonZeroTrendDays = trend.filter((p) => p.total > 0).length;
  const trendIsSparse =
    trend.length < 2 || nonZeroTrendDays === 0 || (trend.length >= 7 && nonZeroTrendDays / trend.length < 0.15);

  return (
    <div className="flex flex-col gap-8">
      {/* Greeting + primary CTA */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            {greeting(now)}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-0.5 text-sm text-zinc-500">Here&apos;s what&apos;s happening at {business.businessName} today.</p>
        </div>
        <LinkButton href="/appointments/workspace/new" className="self-start sm:self-auto">
          + New appointment
        </LinkButton>
      </div>

      {/* Today's hero KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {heroCards.map((card) => (
          <KpiCard key={card.label} label={card.label} value={card.value} tone={card.tone} icon={card.icon} />
        ))}
      </div>

      {/* Today's operations */}
      <section>
        <SectionHeader
          title="Today's schedule"
          action={
            <Link href="/appointments/workspace/calendar" className="text-sm font-medium text-zinc-500 hover:text-zinc-800">
              View calendar &rarr;
            </Link>
          }
        />
        <Card className="p-0">
          {todaysAppointments.length === 0 ? (
            <div className="p-5">
              <EmptyState title="Nothing on the schedule today" description="New bookings made today will show up here." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-100 text-xs text-zinc-400">
                    <th className="py-2.5 pl-5 pr-3 font-medium">Time</th>
                    <th className="px-3 py-2.5 font-medium">Patient</th>
                    <th className="px-3 py-2.5 font-medium">Practitioner</th>
                    <th className="px-3 py-2.5 font-medium">Service</th>
                    <th className="py-2.5 pl-3 pr-5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {todaysAppointments.map((appt) => (
                    <tr key={appt.id} className="border-b border-zinc-50 last:border-0 hover:bg-zinc-50/60">
                      <td className="py-2.5 pl-5 pr-3 font-medium text-zinc-900">
                        <Link href={`/appointments/workspace/appointments?appointment=${appt.id}`} className="hover:underline">
                          {formatTime(appt.startsAt, timeZone)}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-zinc-700">{appt.contactName ?? "Unknown patient"}</td>
                      <td className="px-3 py-2.5 text-zinc-500">{appt.resourceName}</td>
                      <td className="px-3 py-2.5 text-zinc-500">{appt.serviceName}</td>
                      <td className="py-2.5 pl-3 pr-5">
                        <StatusBadge status={appt.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>

      {/* Requiring attention */}
      <section>
        <SectionHeader title="Requiring attention" />
        {today.appointmentsRequiringAttention.length === 0 ? (
          <Card className="bg-emerald-50/40">
            <p className="text-sm text-zinc-600">Nothing pending — every past appointment has a real status.</p>
          </Card>
        ) : (
          <Card className="flex flex-col gap-2 p-3">
            {today.appointmentsRequiringAttention.map((a) => (
              <Link
                key={a.id}
                href={`/appointments/workspace/appointments?appointment=${a.id}`}
                className="flex items-center justify-between rounded-lg bg-amber-50 px-3.5 py-2.5 text-sm hover:bg-amber-100"
              >
                <span className="font-medium text-amber-900">{a.contactName ?? "Unknown patient"}</span>
                <span className="text-amber-700">{formatTime(a.startsAt, timeZone)} &middot; {a.resourceName}</span>
              </Link>
            ))}
          </Card>
        )}
      </section>

      {/* Analytics */}
      <section className="flex flex-col gap-4 border-t border-zinc-200 pt-8">
        <SectionHeader title="Analytics" />
        <DashboardFilters resources={resources ?? []} services={services ?? []} />

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">{period.label}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <KpiCard compact label="Total" value={kpis.total} />
            <KpiCard compact label="Confirmed" value={kpis.confirmed} tone="info" />
            <KpiCard compact label="Completed" value={kpis.completed} tone="positive" />
            <KpiCard compact label="Cancelled" value={kpis.cancelled} tone="danger" />
            <KpiCard compact label="Rescheduled" value={kpis.rescheduled} tone="violet" />
            <KpiCard compact label="No-shows" value={kpis.noShow} tone="warm" />
            <KpiCard compact label="New patients" value={kpis.newPatient} />
            <KpiCard compact label="Existing patients" value={kpis.existingPatient} />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <KpiCard compact label="Completion rate" value={formatPercent(kpis.completionRate)} tone="positive" />
            <KpiCard compact label="Cancellation rate" value={formatPercent(kpis.cancellationRate)} tone="danger" />
            <KpiCard compact label="No-show rate" value={formatPercent(kpis.noShowRate)} tone="warm" />
          </div>
        </div>

        <Card>
          <SectionHeader title="Insights" />
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            <InsightStat label="Conversion rate" value={formatPercent(insights.conversionRate)} />
            <InsightStat label="Upcoming" value={String(insights.upcomingCount)} />
            <InsightStat label="Avg per practitioner" value={insights.averageAppointmentsPerPractitioner.toFixed(1)} />
            <InsightStat
              label="Top practitioner"
              value={insights.topPractitioner ? `${insights.topPractitioner.resourceName} (${insights.topPractitioner.total})` : "—"}
            />
            <InsightStat
              label="Busiest day"
              value={insights.busiestDayOfWeek ? `${DAY_LABELS[insights.busiestDayOfWeek.dayOfWeek]} (${insights.busiestDayOfWeek.count})` : "—"}
            />
            <InsightStat
              label="Busiest service"
              value={insights.busiestService ? `${insights.busiestService.serviceName} (${insights.busiestService.count})` : "—"}
            />
            <InsightStat
              label="Avg booking lead time"
              value={insights.averageBookingLeadTimeHours !== null ? formatLeadTime(insights.averageBookingLeadTimeHours) : "—"}
            />
            <InsightStat label="Patient growth" value={`${insights.patientGrowth.newPatients} new · ${insights.patientGrowth.returningPatients} returning`} />
          </dl>
          <p className="mt-4 text-xs text-zinc-400">
            New patients {patientSplit.newPatient} · Existing patients {patientSplit.existingPatient}
            {patientSplit.unspecified > 0 ? ` · Unspecified ${patientSplit.unspecified}` : ""}
          </p>
        </Card>

        <Card>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-zinc-900">Appointment trend</p>
            {nonZeroTrendDays > 0 && (
              <div className="flex gap-3 text-xs text-zinc-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-zinc-900" /> Total
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Completed
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500" /> Cancelled
                </span>
              </div>
            )}
          </div>
          {trendIsSparse ? (
            <div className="flex h-28 flex-col items-center justify-center gap-1 rounded-xl bg-zinc-50 text-center">
              <p className="text-sm font-medium text-zinc-600">Not much activity yet in this period</p>
              <p className="text-xs text-zinc-400">The trend fills in as more appointments happen.</p>
            </div>
          ) : (
            <TrendChart trend={trend} />
          )}
        </Card>

        <Card>
          <SectionHeader title="Practitioner performance" />
          {doctorPerformance.length === 0 ? (
            <EmptyState title="No active practitioners yet" />
          ) : (
            <div className="flex flex-col gap-2">
              {doctorPerformance.map((row) => (
                <Link
                  key={row.resourceId}
                  href={`/appointments/workspace/practitioners/${row.resourceId}`}
                  className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-xl border border-zinc-100 px-4 py-3 transition-colors hover:border-zinc-200 hover:bg-zinc-50/60"
                >
                  <div className="min-w-[140px]">
                    <p className="font-medium text-zinc-900">{row.resourceName}</p>
                    <p className="text-xs text-zinc-400">{row.mostBookedService ?? "No bookings yet"}</p>
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-zinc-600">
                    <MiniStat label="Total" value={row.total} />
                    <MiniStat label="Completed" value={row.completed} />
                    <MiniStat label="Cancelled" value={row.cancelled} />
                    <MiniStat label="No-shows" value={row.noShow} />
                    <MiniStat label="Utilisation" value={row.utilisationPercent !== null ? `${row.utilisationPercent}%` : "—"} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <SectionHeader title="Practitioners working today" />
          <p className="text-sm text-zinc-600">
            {today.doctorsWorkingToday.length > 0 ? today.doctorsWorkingToday.map((d) => d.resourceName).join(", ") : "None scheduled"}
          </p>
          {(today.recentCancellations.length > 0 || today.recentReschedules.length > 0) && (
            <>
              <p className="mb-1.5 mt-4 text-xs font-semibold uppercase tracking-wide text-zinc-400">Recent activity</p>
              <ul className="flex flex-col gap-1.5 text-sm">
                {today.recentCancellations.map((e) => (
                  <li key={e.id} className="flex justify-between text-zinc-600">
                    <span>Cancelled</span>
                    <span className="text-xs text-zinc-400">{formatTime(e.createdAt, timeZone)}</span>
                  </li>
                ))}
                {today.recentReschedules.map((e) => (
                  <li key={e.id} className="flex justify-between text-zinc-600">
                    <span>Rescheduled</span>
                    <span className="text-xs text-zinc-400">{formatTime(e.createdAt, timeZone)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </section>
    </div>
  );
}

function InsightStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-semibold text-zinc-900" title={value}>
        {value}
      </dd>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string | number }) {
  return (
    <span>
      <span className="text-zinc-400">{label}</span> <span className="font-medium text-zinc-900">{value}</span>
    </span>
  );
}
