"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AppointmentDetail } from "@/lib/appointments/workspace/queries";
import {
  markCompletedAction,
  markNoShowAction,
  cancelAppointmentWorkspaceAction,
  rescheduleAppointmentWorkspaceAction,
} from "@/lib/appointments/actions/workspace";
import { StatusBadge, PatientTypeBadge } from "./status-badge";

const EVENT_LABELS: Record<string, string> = {
  hold_created: "Hold created",
  hold_confirmed: "Confirmed",
  reschedule_requested: "Reschedule requested",
  rescheduled: "Rescheduled",
  cancelled: "Cancelled",
  completed: "Marked completed",
  no_show: "Marked no-show",
  hold_expired: "Hold expired",
};

function formatDateTime(iso: string, timeZone: string) {
  // Explicit locale AND explicit timeZone -- this is a "use client"
  // component, so it's rendered once during SSR and again on the client
  // during hydration; an ambient (server- vs browser-)default locale or
  // timezone can format the same instant differently between those two
  // passes, which React reports as a hydration mismatch and forces a full
  // client re-render. The explicit timeZone also fixes the same
  // wrong-time-displayed bug as everywhere else in this app: without it,
  // this fell back to the server process's own default timezone, not the
  // business's.
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
}

export function AppointmentDrawer({
  detail,
  closeHref,
  timeZone,
}: {
  detail: AppointmentDetail;
  closeHref: string;
  timeZone: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [showReschedule, setShowReschedule] = useState(false);
  const [newStartsAt, setNewStartsAt] = useState("");

  const canAct = detail.status === "confirmed";

  function runAction(action: () => Promise<{ ok: boolean; reason?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.reason === "slot_conflict" ? "That time is no longer available." : "Action failed. Please try again.");
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <Link href={closeHref} className="absolute inset-0 bg-zinc-900/30" aria-label="Close" />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-zinc-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-zinc-100 px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Appointment</p>
            <h2 className="mt-1 text-lg font-semibold text-zinc-900">{detail.serviceName}</h2>
            <p className="mt-1 text-sm text-zinc-500">{formatDateTime(detail.startsAt, timeZone)}</p>
          </div>
          <Link href={closeHref} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600">
            Close
          </Link>
        </div>

        <div className="flex flex-col gap-6 px-6 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={detail.status} />
            <PatientTypeBadge patientType={detail.patientType} />
          </div>

          <section className="flex flex-col gap-1.5 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Patient</p>
            {detail.contactId ? (
              <Link href={`/appointments/workspace/patients/${detail.contactId}`} className="font-medium text-zinc-900 hover:underline">
                {detail.contactName ?? "Unknown"}
              </Link>
            ) : (
              <p className="font-medium text-zinc-900">{detail.contactName ?? "Unknown"}</p>
            )}
            {detail.contactEmail && <p className="text-zinc-500">{detail.contactEmail}</p>}
            {detail.contactPhone && <p className="text-zinc-500">{detail.contactPhone}</p>}
          </section>

          <section className="flex flex-col gap-1.5 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Practitioner &amp; service</p>
            <p className="text-zinc-700">{detail.resourceName}</p>
            <p className="text-zinc-500">
              {detail.serviceName} · {detail.serviceDurationMinutes} min
            </p>
          </section>

          {detail.notes && (
            <section className="flex flex-col gap-1.5 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Booking note</p>
              <p className="rounded-lg bg-zinc-50 px-3 py-2 text-zinc-700">{detail.notes}</p>
            </section>
          )}

          <section className="flex flex-col gap-1.5 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Notifications</p>
            {detail.notifications.length === 0 && <p className="text-zinc-400">No notifications queued.</p>}
            <ul className="flex flex-col gap-1.5">
              {detail.notifications.map((n) => (
                <li key={n.id} className="flex items-center justify-between rounded-lg border border-zinc-100 px-3 py-2">
                  <span className="text-zinc-700">
                    {n.notificationType.replace(/_/g, " ")} · {n.channel}
                  </span>
                  <span className="text-xs text-zinc-500">{n.status}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="flex flex-col gap-1.5 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Activity</p>
            <ol className="flex flex-col gap-2 border-l border-zinc-100 pl-4">
              {detail.events.map((e) => (
                <li key={e.id} className="text-xs">
                  <p className="font-medium text-zinc-700">{EVENT_LABELS[e.eventType] ?? e.eventType}</p>
                  <p className="text-zinc-400">{formatDateTime(e.createdAt, timeZone)}</p>
                </li>
              ))}
            </ol>
          </section>

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}

          {canAct && (
            <section className="flex flex-col gap-2 border-t border-zinc-100 pt-5">
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => runAction(() => markCompletedAction(detail.id))}
                  className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
                >
                  Mark completed
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => runAction(() => markNoShowAction(detail.id))}
                  className="flex-1 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 ring-1 ring-inset ring-red-200 hover:bg-red-100 disabled:opacity-40"
                >
                  Mark no-show
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => setShowReschedule((v) => !v)}
                  className="flex-1 rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                >
                  Reschedule
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => runAction(() => cancelAppointmentWorkspaceAction(detail.id))}
                  className="flex-1 rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-500 hover:bg-zinc-50 disabled:opacity-40"
                >
                  Cancel appointment
                </button>
              </div>
              {showReschedule && (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="datetime-local"
                    value={newStartsAt}
                    onChange={(e) => setNewStartsAt(e.target.value)}
                    className="flex-1 rounded-lg border border-zinc-200 px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    disabled={isPending || !newStartsAt}
                    onClick={() =>
                      runAction(() =>
                        rescheduleAppointmentWorkspaceAction(detail.id, new Date(newStartsAt).toISOString()),
                      )
                    }
                    className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
                  >
                    Confirm
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
