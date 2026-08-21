import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { fetchAppointmentsInRange, fetchAppointmentDetail } from "@/lib/appointments/workspace/queries";
import { fetchBusinessTimeZone } from "@/lib/appointments/workspace/business-time-zone";
import { AppointmentChip } from "../appointment-chip";
import { AppointmentDrawer } from "../appointment-drawer";
import { ListFilters } from "./list-filters";

type SearchParams = {
  resourceId?: string;
  serviceId?: string;
  status?: string;
  search?: string;
  from?: string;
  to?: string;
  appointment?: string;
};

function defaultFrom(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 30));
}

function defaultTo(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 60, 23, 59, 59, 999));
}

function parseDateParam(value: string | undefined, fallback: Date, endOfDay: boolean): Date {
  if (!value) return fallback;
  const parsed = new Date(endOfDay ? `${value}T23:59:59.999Z` : `${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

export default async function AppointmentListPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const from = parseDateParam(params.from, defaultFrom(), false);
  const to = parseDateParam(params.to, defaultTo(), true);

  const [{ data: resources }, { data: services }, appointments, timeZone] = await Promise.all([
    supabase.from("resources").select("id, name").eq("business_id", business.businessId).eq("is_active", true).order("name"),
    supabase.from("services").select("id, name").eq("business_id", business.businessId).eq("is_active", true).order("name"),
    fetchAppointmentsInRange(supabase, business.businessId, {
      from,
      to,
      resourceId: params.resourceId,
      serviceId: params.serviceId,
      statuses: params.status ? [params.status] : undefined,
      search: params.search,
    }),
    fetchBusinessTimeZone(supabase, business.businessId),
  ]);

  const detail = params.appointment ? await fetchAppointmentDetail(supabase, business.businessId, params.appointment) : null;
  const closeSearch = new URLSearchParams();
  if (params.resourceId) closeSearch.set("resourceId", params.resourceId);
  if (params.serviceId) closeSearch.set("serviceId", params.serviceId);
  if (params.status) closeSearch.set("status", params.status);
  if (params.search) closeSearch.set("search", params.search);
  if (params.from) closeSearch.set("from", params.from);
  if (params.to) closeSearch.set("to", params.to);
  const closeQs = closeSearch.toString();
  const closeHref = closeQs ? `/appointments/workspace/appointments?${closeQs}` : "/appointments/workspace/appointments";

  function hrefForAppointment(appointmentId: string) {
    const search = new URLSearchParams(closeSearch);
    search.set("appointment", appointmentId);
    return `/appointments/workspace/appointments?${search.toString()}`;
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-zinc-900">Appointments</h1>
        <p className="text-sm text-zinc-500">
          {appointments.length} result{appointments.length === 1 ? "" : "s"}
        </p>
      </div>

      <ListFilters resources={resources ?? []} services={services ?? []} />

      <div className="flex flex-col gap-2">
        {appointments.length === 0 && (
          <div className="rounded-xl border border-dashed border-zinc-200 py-10 text-center text-sm text-zinc-400">
            No appointments match these filters.
          </div>
        )}
        {appointments.map((a) => (
          <AppointmentChip key={a.id} appointment={a} href={hrefForAppointment(a.id)} timeZone={timeZone} />
        ))}
      </div>

      {detail && <AppointmentDrawer detail={detail} closeHref={closeHref} timeZone={timeZone} />}
    </div>
  );
}
