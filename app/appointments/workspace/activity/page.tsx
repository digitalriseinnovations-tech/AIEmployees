import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { fetchBusinessTimeZone } from "@/lib/appointments/workspace/business-time-zone";
import { PageHeader, SectionHeader } from "../../_components/ui";

const EVENT_LABELS: Record<string, string> = {
  hold_created: "Hold created",
  hold_confirmed: "Booking confirmed",
  reschedule_requested: "Reschedule requested",
  rescheduled: "Rescheduled",
  cancelled: "Cancelled",
  completed: "Marked completed",
  no_show: "Marked no-show",
  hold_expired: "Hold expired",
};

const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  confirmation: "Booking confirmation",
  reschedule: "Reschedule notice",
  cancellation: "Cancellation notice",
  reminder_24h: "24-hour reminder",
  reminder_2h: "2-hour reminder",
};

const NOTIFICATION_STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-100 text-amber-700",
  sent: "bg-blue-100 text-blue-700",
  delivered: "bg-emerald-100 text-emerald-700",
  failed: "bg-red-100 text-red-700",
};

function formatDateTime(iso: string, timeZone: string) {
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
}

export default async function ActivityPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const [{ data: events }, { data: notifications }, timeZone] = await Promise.all([
    supabase
      .from("appointment_events")
      .select("id, event_type, created_at, previous_starts_at, previous_ends_at")
      .eq("business_id", business.businessId)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("notification_jobs")
      .select("id, notification_type, status, created_at, sent_at")
      .eq("business_id", business.businessId)
      .order("created_at", { ascending: false })
      .limit(30),
    fetchBusinessTimeZone(supabase, business.businessId),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Reminders & activity" description="Booking confirmations, reminders, and the full appointment activity log." />
      <div className="grid gap-6 lg:grid-cols-2">
      <section className="flex flex-col gap-3">
        <SectionHeader title="Recent activity" />
        <p className="-mt-2 text-sm text-zinc-500">Every booking, reschedule and cancellation, most recent first.</p>
        <div className="flex flex-col divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white">
          {(events ?? []).length === 0 && <p className="px-4 py-6 text-center text-sm text-zinc-400">No activity yet.</p>}
          {(events ?? []).map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="font-medium text-zinc-800">{EVENT_LABELS[e.event_type] ?? e.event_type}</span>
              <span className="text-xs text-zinc-400">{formatDateTime(e.created_at, timeZone)}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <SectionHeader title="Reminders & notifications" />
        <p className="-mt-2 text-sm text-zinc-500">Confirmation, reschedule, cancellation and reminder emails.</p>
        <div className="flex flex-col divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white">
          {(notifications ?? []).length === 0 && <p className="px-4 py-6 text-center text-sm text-zinc-400">No notifications yet.</p>}
          {(notifications ?? []).map((n) => (
            <div key={n.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <div>
                <p className="font-medium text-zinc-800">{NOTIFICATION_TYPE_LABELS[n.notification_type] ?? n.notification_type}</p>
                <p className="text-xs text-zinc-400">{formatDateTime(n.created_at, timeZone)}</p>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${NOTIFICATION_STATUS_STYLE[n.status] ?? "bg-zinc-100 text-zinc-500"}`}>
                {n.status}
              </span>
            </div>
          ))}
        </div>
      </section>
      </div>
    </div>
  );
}
