import Link from "next/link";
import type { EnrichedAppointment } from "@/lib/appointments/workspace/queries";
import { StatusBadge } from "./status-badge";

const STATUS_DOT: Record<string, string> = {
  held: "bg-amber-400",
  confirmed: "bg-blue-500",
  completed: "bg-emerald-500",
  cancelled: "bg-zinc-300",
  no_show: "bg-red-500",
  reschedule_requested: "bg-amber-400",
  cancellation_requested: "bg-amber-400",
};

// Explicit timeZone -- without it, toLocaleTimeString falls back to the
// server process's own default timezone (undefined behavior depending on
// deployment), not the business's. Same bug pattern as the public booking
// pages, fixed here for every staff-facing appointment chip.
function formatTime(iso: string, timeZone: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone });
}

export function AppointmentChip({
  appointment,
  href,
  timeZone,
  dense = false,
}: {
  appointment: EnrichedAppointment;
  href: string;
  timeZone: string;
  dense?: boolean;
}) {
  const dot = STATUS_DOT[appointment.status] ?? "bg-zinc-300";

  if (dense) {
    return (
      <Link
        href={href}
        className="flex items-center gap-1.5 truncate rounded-md bg-white px-1.5 py-1 text-xs shadow-sm ring-1 ring-inset ring-zinc-200 hover:ring-zinc-400"
      >
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
        <span className="truncate text-zinc-700">{formatTime(appointment.startsAt, timeZone)}</span>
        <span className="truncate text-zinc-500">{appointment.contactName ?? appointment.serviceName}</span>
      </Link>
    );
  }

  return (
    <Link
      href={href}
      className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-2.5 text-sm shadow-sm transition-colors hover:border-zinc-300"
    >
      <div className="flex items-center gap-3">
        <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
        <div>
          <p className="font-medium text-zinc-900">
            {formatTime(appointment.startsAt, timeZone)} · {appointment.contactName ?? "Unknown patient"}
          </p>
          <p className="text-xs text-zinc-500">
            {appointment.serviceName} with {appointment.resourceName}
          </p>
        </div>
      </div>
      <StatusBadge status={appointment.status} />
    </Link>
  );
}
