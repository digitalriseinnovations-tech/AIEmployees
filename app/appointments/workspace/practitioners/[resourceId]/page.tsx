import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { resolvePeriod, PERIOD_PRESET_LABELS, type PeriodPreset } from "@/lib/appointments/workspace/period";
import { computePractitionerAnalytics } from "@/lib/appointments/workspace/practitioner-analytics";

type SearchParams = { period?: string };

const VALID_PRESETS: Exclude<PeriodPreset, "custom">[] = ["today", "yesterday", "this_week", "last_week", "this_month", "last_month"];

function isPreset(v: string | undefined): v is Exclude<PeriodPreset, "custom"> {
  return !!v && (VALID_PRESETS as string[]).includes(v);
}

function formatWeek(weekStart: string) {
  return new Date(`${weekStart}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function formatMonth(month: string) {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
}

function MiniBars({ points }: { points: { label: string; count: number }[] }) {
  const max = Math.max(...points.map((p) => p.count), 1);
  return (
    <div className="flex items-end gap-1.5" style={{ height: 64 }}>
      {points.map((p) => (
        <div key={p.label} className="flex flex-1 flex-col items-center gap-1">
          <div
            className="w-full rounded-t bg-indigo-600"
            style={{ height: `${Math.max((p.count / max) * 48, p.count > 0 ? 4 : 1)}px` }}
            title={`${p.label}: ${p.count}`}
          />
          <span className="text-[10px] text-zinc-400">{p.label}</span>
        </div>
      ))}
    </div>
  );
}

export default async function PractitionerAnalyticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ resourceId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const business = await resolveActiveBusinessOrRedirect();
  const { resourceId } = await params;
  const { period: periodParam } = await searchParams;
  const supabase = await createClient();

  const preset = isPreset(periodParam) ? periodParam : "this_month";
  const period = resolvePeriod(preset, undefined);

  const analytics = await computePractitionerAnalytics(supabase, business.businessId, resourceId, period);
  if (!analytics) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/appointments/workspace" className="text-sm text-zinc-500 hover:text-zinc-800">
          &larr; Back to dashboard
        </Link>
        <h1 className="mt-1 text-lg font-semibold text-zinc-900">{analytics.resourceName}</h1>
      </div>

      <nav className="flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1">
        {VALID_PRESETS.map((p) => (
          <Link
            key={p}
            href={`/appointments/workspace/practitioners/${resourceId}?period=${p}`}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              preset === p ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800"
            }`}
          >
            {PERIOD_PRESET_LABELS[p]}
          </Link>
        ))}
      </nav>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Appointments", value: analytics.total },
          { label: "Completed", value: analytics.completed },
          { label: "Cancelled", value: analytics.cancelled },
          { label: "Rescheduled", value: analytics.rescheduled },
          { label: "No-shows", value: analytics.noShow },
          { label: "Completion %", value: `${analytics.completionPercent}%` },
          { label: "Avg bookings/day", value: analytics.averageBookingsPerDay.toFixed(1) },
          { label: "Upcoming today", value: analytics.upcomingToday },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="text-2xl font-semibold text-zinc-900">{card.value}</p>
            <p className="mt-0.5 text-sm text-zinc-500">{card.label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="mb-3 text-sm font-semibold text-zinc-900">Weekly trend (last 8 weeks)</p>
          <MiniBars points={analytics.weeklyTrend.map((w) => ({ label: formatWeek(w.weekStart), count: w.count }))} />
        </section>
        <section className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="mb-3 text-sm font-semibold text-zinc-900">Monthly trend (last 6 months)</p>
          <MiniBars points={analytics.monthlyTrend.map((m) => ({ label: formatMonth(m.month), count: m.count }))} />
        </section>
      </div>
    </div>
  );
}
