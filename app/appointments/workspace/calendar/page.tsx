import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { fetchAppointmentsInRange, fetchAppointmentDetail } from "@/lib/appointments/workspace/queries";
import { fetchBusinessTimeZone } from "@/lib/appointments/workspace/business-time-zone";
import {
  parseAnchorDate,
  toDateParam,
  resolveCalendarRange,
  stepAnchor,
  monthGridDays,
  isSameUtcDay,
  type CalendarView,
} from "@/lib/appointments/workspace/calendar-range";
import { AppointmentChip } from "../appointment-chip";
import { AppointmentDrawer } from "../appointment-drawer";
import { CalendarFilters } from "./calendar-filters";

const VIEWS: { value: CalendarView; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "agenda", label: "Agenda" },
];

type SearchParams = {
  view?: string;
  date?: string;
  resourceId?: string;
  serviceId?: string;
  appointment?: string;
};

function isCalendarView(v: string | undefined): v is CalendarView {
  return v === "day" || v === "week" || v === "month" || v === "agenda";
}

function buildHref(params: SearchParams, overrides: Partial<SearchParams>) {
  const merged = { ...params, ...overrides };
  const search = new URLSearchParams();
  if (merged.view) search.set("view", merged.view);
  if (merged.date) search.set("date", merged.date);
  if (merged.resourceId) search.set("resourceId", merged.resourceId);
  if (merged.serviceId) search.set("serviceId", merged.serviceId);
  if (merged.appointment) search.set("appointment", merged.appointment);
  const qs = search.toString();
  return qs ? `/appointments/workspace/calendar?${qs}` : "/appointments/workspace/calendar";
}

function formatRangeLabel(view: CalendarView, from: Date) {
  if (view === "month") return from.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  if (view === "day") return from.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  return from.toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const view: CalendarView = isCalendarView(params.view) ? params.view : "week";
  const anchor = parseAnchorDate(params.date);
  const { from, to } = resolveCalendarRange(view, anchor);

  const [{ data: resources }, { data: services }, appointments, timeZone] = await Promise.all([
    supabase.from("resources").select("id, name").eq("business_id", business.businessId).eq("is_active", true).order("name"),
    supabase.from("services").select("id, name").eq("business_id", business.businessId).eq("is_active", true).order("name"),
    fetchAppointmentsInRange(supabase, business.businessId, {
      from,
      to,
      resourceId: params.resourceId,
      serviceId: params.serviceId,
    }),
    fetchBusinessTimeZone(supabase, business.businessId),
  ]);

  const detail = params.appointment ? await fetchAppointmentDetail(supabase, business.businessId, params.appointment) : null;
  const closeHref = buildHref(params, { appointment: undefined });

  const prevAnchor = toDateParam(stepAnchor(view, anchor, -1));
  const nextAnchor = toDateParam(stepAnchor(view, anchor, 1));
  const todayAnchor = toDateParam(new Date());

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <nav className="flex gap-1 rounded-lg bg-zinc-100 p-1">
            {VIEWS.map((v) => (
              <Link
                key={v.value}
                href={buildHref(params, { view: v.value })}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  view === v.value ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800"
                }`}
              >
                {v.label}
              </Link>
            ))}
          </nav>
          <div className="ml-3 flex items-center gap-1">
            <Link href={buildHref(params, { date: prevAnchor })} className="rounded-md px-2 py-1.5 text-sm text-zinc-500 hover:bg-zinc-100">
              ←
            </Link>
            <Link href={buildHref(params, { date: todayAnchor })} className="rounded-md px-2.5 py-1.5 text-sm text-zinc-500 hover:bg-zinc-100">
              Today
            </Link>
            <Link href={buildHref(params, { date: nextAnchor })} className="rounded-md px-2 py-1.5 text-sm text-zinc-500 hover:bg-zinc-100">
              →
            </Link>
          </div>
          <h1 className="ml-2 text-base font-semibold text-zinc-900">{formatRangeLabel(view, from)}</h1>
        </div>
        <CalendarFilters resources={resources ?? []} services={services ?? []} />
      </div>

      {view === "day" && (
        <div className="flex flex-col gap-2">
          {appointments.length === 0 && <EmptyState />}
          {appointments.map((a) => (
            <AppointmentChip key={a.id} appointment={a} href={buildHref(params, { appointment: a.id })} timeZone={timeZone} />
          ))}
        </div>
      )}

      {view === "week" && (
        <div className="grid grid-cols-7 gap-3">
          {Array.from({ length: 7 }, (_, i) => new Date(from.getTime() + i * 86_400_000)).map((day) => {
            const dayAppointments = appointments.filter((a) => isSameUtcDay(new Date(a.startsAt), day));
            return (
              <div key={day.toISOString()} className="flex flex-col gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  {day.toLocaleDateString(undefined, { weekday: "short", day: "numeric", timeZone: "UTC" })}
                </p>
                <div className="flex flex-col gap-1.5">
                  {dayAppointments.map((a) => (
                    <AppointmentChip key={a.id} appointment={a} href={buildHref(params, { appointment: a.id })} timeZone={timeZone} dense />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {view === "month" && (
        <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-zinc-200 bg-zinc-200">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label) => (
            <div key={label} className="bg-zinc-50 px-2 py-1.5 text-center text-xs font-semibold text-zinc-400">
              {label}
            </div>
          ))}
          {monthGridDays(anchor).map((day) => {
            const dayAppointments = appointments.filter((a) => isSameUtcDay(new Date(a.startsAt), day));
            const inMonth = day.getUTCMonth() === anchor.getUTCMonth();
            const visible = dayAppointments.slice(0, 3);
            const overflow = dayAppointments.length - visible.length;
            return (
              <div key={day.toISOString()} className={`flex min-h-28 flex-col gap-1 bg-white p-1.5 ${inMonth ? "" : "opacity-40"}`}>
                <Link
                  href={buildHref(params, { view: "day", date: toDateParam(day) })}
                  className="self-start rounded px-1 text-xs font-medium text-zinc-500 hover:bg-zinc-100"
                >
                  {day.getUTCDate()}
                </Link>
                {visible.map((a) => (
                  <AppointmentChip key={a.id} appointment={a} href={buildHref(params, { appointment: a.id })} timeZone={timeZone} dense />
                ))}
                {overflow > 0 && (
                  <Link
                    href={buildHref(params, { view: "day", date: toDateParam(day) })}
                    className="px-1 text-xs text-zinc-400 hover:text-zinc-600"
                  >
                    +{overflow} more
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      )}

      {view === "agenda" && (
        <div className="flex flex-col gap-6">
          {appointments.length === 0 && <EmptyState />}
          {Array.from({ length: 14 }, (_, i) => new Date(from.getTime() + i * 86_400_000))
            .map((day) => ({ day, dayAppointments: appointments.filter((a) => isSameUtcDay(new Date(a.startsAt), day)) }))
            .filter(({ dayAppointments }) => dayAppointments.length > 0)
            .map(({ day, dayAppointments }) => (
              <div key={day.toISOString()} className="flex flex-col gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  {day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })}
                </p>
                <div className="flex flex-col gap-2">
                  {dayAppointments.map((a) => (
                    <AppointmentChip key={a.id} appointment={a} href={buildHref(params, { appointment: a.id })} timeZone={timeZone} />
                  ))}
                </div>
              </div>
            ))}
        </div>
      )}

      {detail && <AppointmentDrawer detail={detail} closeHref={closeHref} timeZone={timeZone} />}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-zinc-200 py-10 text-center text-sm text-zinc-400">
      No appointments in this range.
    </div>
  );
}
