import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { resolvePeriod, type PeriodPreset } from "@/lib/appointments/workspace/period";
import { computeDashboard } from "@/lib/appointments/workspace/dashboard";
import { DAY_LABELS } from "@/lib/appointments/day-labels";
import { DashboardFilters } from "./dashboard-filters";
import { TrendChart } from "./trend-chart";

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

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function formatPercent(n: number) {
  return `${Math.round(n * 100)}%`;
}

function formatLeadTime(hours: number): string {
  if (hours < 48) return `${Math.round(hours)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const preset = isPreset(params.period) ? params.period : "today";
  const period = resolvePeriod(preset, params.from && params.to ? { from: params.from, to: params.to } : undefined);

  const [{ data: resources }, { data: services }, dashboard] = await Promise.all([
    supabase.from("resources").select("id, name").eq("business_id", business.businessId).eq("is_active", true).order("name"),
    supabase.from("services").select("id, name").eq("business_id", business.businessId).eq("is_active", true).order("name"),
    computeDashboard(supabase, business.businessId, period, {
      resourceId: params.resourceId,
      serviceId: params.serviceId,
    }),
  ]);

  const { kpis, doctorPerformance, trend, patientSplit, today, insights } = dashboard;

  const kpiCards = [
    { label: "Total", value: kpis.total },
    { label: "Confirmed", value: kpis.confirmed },
    { label: "Completed", value: kpis.completed },
    { label: "Cancelled", value: kpis.cancelled },
    { label: "Rescheduled", value: kpis.rescheduled },
    { label: "No-shows", value: kpis.noShow },
    { label: "New patients", value: kpis.newPatient },
    { label: "Existing patients", value: kpis.existingPatient },
  ];

  return (
    <div className="flex flex-col gap-6">
      <DashboardFilters resources={resources ?? []} services={services ?? []} />

      <section>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">{period.label}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {kpiCards.map((card) => (
            <div key={card.label} className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-2xl font-semibold text-zinc-900">{card.value}</p>
              <p className="mt-0.5 text-sm text-zinc-500">{card.label}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-3">
          <RateCard label="Completion rate" value={kpis.completionRate} />
          <RateCard label="Cancellation rate" value={kpis.cancellationRate} />
          <RateCard label="No-show rate" value={kpis.noShowRate} />
        </div>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <p className="mb-3 text-sm font-semibold text-zinc-900">Insights</p>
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
          <InsightStat
            label="Patient growth"
            value={`${insights.patientGrowth.newPatients} new · ${insights.patientGrowth.returningPatients} returning`}
          />
        </dl>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm font-semibold text-zinc-900">Appointment trend</p>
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
        </div>
        <TrendChart trend={trend} />
        <p className="mt-2 text-xs text-zinc-400">
          New patients {patientSplit.newPatient} · Existing patients {patientSplit.existingPatient}
          {patientSplit.unspecified > 0 ? ` · Unspecified ${patientSplit.unspecified}` : ""}
        </p>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <p className="mb-3 text-sm font-semibold text-zinc-900">Practitioner performance</p>
        {doctorPerformance.length === 0 ? (
          <p className="text-sm text-zinc-400">No active practitioners yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-100 text-xs text-zinc-400">
                  <th className="py-2 pr-4 font-medium">Practitioner</th>
                  <th className="px-3 py-2 font-medium">Total</th>
                  <th className="px-3 py-2 font-medium">Completed</th>
                  <th className="px-3 py-2 font-medium">Cancelled</th>
                  <th className="px-3 py-2 font-medium">Rescheduled</th>
                  <th className="px-3 py-2 font-medium">No-shows</th>
                  <th className="px-3 py-2 font-medium">New</th>
                  <th className="px-3 py-2 font-medium">Existing</th>
                  <th className="px-3 py-2 font-medium">Most-booked service</th>
                  <th className="px-3 py-2 font-medium">Utilisation</th>
                </tr>
              </thead>
              <tbody>
                {doctorPerformance.map((row) => (
                  <tr key={row.resourceId} className="border-b border-zinc-50 last:border-0">
                    <td className="py-2.5 pr-4 font-medium text-zinc-900">
                      <Link href={`/appointments/workspace/practitioners/${row.resourceId}`} className="hover:underline">
                        {row.resourceName}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 text-zinc-700">{row.total}</td>
                    <td className="px-3 py-2.5 text-zinc-700">{row.completed}</td>
                    <td className="px-3 py-2.5 text-zinc-700">{row.cancelled}</td>
                    <td className="px-3 py-2.5 text-zinc-700">{row.rescheduled}</td>
                    <td className="px-3 py-2.5 text-zinc-700">{row.noShow}</td>
                    <td className="px-3 py-2.5 text-zinc-700">{row.newPatients}</td>
                    <td className="px-3 py-2.5 text-zinc-700">{row.existingPatients}</td>
                    <td className="px-3 py-2.5 text-zinc-500">{row.mostBookedService ?? "—"}</td>
                    <td className="px-3 py-2.5 text-zinc-500">{row.utilisationPercent !== null ? `${row.utilisationPercent}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="mb-3 text-sm font-semibold text-zinc-900">Today</p>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Appointments</dt>
            <dd className="text-right font-medium text-zinc-900">{today.todaysAppointments}</dd>
            <dt className="text-zinc-500">Upcoming</dt>
            <dd className="text-right font-medium text-zinc-900">{today.upcomingToday}</dd>
            <dt className="text-zinc-500">Completed</dt>
            <dd className="text-right font-medium text-zinc-900">{today.completedToday}</dd>
            <dt className="text-zinc-500">Cancelled</dt>
            <dd className="text-right font-medium text-zinc-900">{today.cancelledToday}</dd>
            <dt className="text-zinc-500">Rescheduled</dt>
            <dd className="text-right font-medium text-zinc-900">{today.rescheduledToday}</dd>
            <dt className="text-zinc-500">No-shows</dt>
            <dd className="text-right font-medium text-zinc-900">{today.noShowToday}</dd>
          </dl>
          {today.nextAppointment && (
            <div className="mt-4 rounded-lg bg-zinc-50 px-3 py-2 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Next appointment</p>
              <p className="mt-1 text-zinc-800">
                {formatTime(today.nextAppointment.startsAt)} · {today.nextAppointment.contactName ?? "Unknown patient"}
              </p>
              <p className="text-xs text-zinc-500">{today.nextAppointment.resourceName}</p>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="mb-3 text-sm font-semibold text-zinc-900">Requiring attention</p>
          {today.appointmentsRequiringAttention.length === 0 ? (
            <p className="text-sm text-zinc-400">Nothing pending — all past appointments have a status.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {today.appointmentsRequiringAttention.map((a) => (
                <li key={a.id}>
                  <Link href={`/appointments/workspace/appointments?appointment=${a.id}`} className="flex justify-between rounded-lg bg-amber-50 px-3 py-2 text-sm hover:bg-amber-100">
                    <span className="text-amber-900">{a.contactName ?? "Unknown patient"}</span>
                    <span className="text-amber-700">{formatTime(a.startsAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-400">Doctors working today</p>
          <p className="text-sm text-zinc-600">
            {today.doctorsWorkingToday.length > 0 ? today.doctorsWorkingToday.map((d) => d.resourceName).join(", ") : "None scheduled"}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="mb-3 text-sm font-semibold text-zinc-900">Recent activity</p>
          <ul className="flex flex-col gap-2 text-sm">
            {today.recentCancellations.map((e) => (
              <li key={e.id} className="flex justify-between text-zinc-600">
                <span>Cancelled</span>
                <span className="text-xs text-zinc-400">{formatTime(e.createdAt)}</span>
              </li>
            ))}
            {today.recentReschedules.map((e) => (
              <li key={e.id} className="flex justify-between text-zinc-600">
                <span>Rescheduled</span>
                <span className="text-xs text-zinc-400">{formatTime(e.createdAt)}</span>
              </li>
            ))}
            {today.recentCancellations.length === 0 && today.recentReschedules.length === 0 && (
              <p className="text-zinc-400">No recent changes.</p>
            )}
          </ul>
          {today.newPatientAppointmentsToday.length > 0 && (
            <>
              <p className="mt-4 mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-400">New patients today</p>
              <ul className="flex flex-col gap-1 text-sm text-zinc-600">
                {today.newPatientAppointmentsToday.map((a) => (
                  <li key={a.id}>
                    {a.contactName ?? "Unknown patient"} · {formatTime(a.startsAt)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function RateCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4">
      <p className="text-xl font-semibold text-zinc-900">{formatPercent(value)}</p>
      <p className="mt-0.5 text-sm text-zinc-500">{label}</p>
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
