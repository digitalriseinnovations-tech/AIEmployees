import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { requireUser } from "@/lib/auth/tenant-context";
import { fetchLinkedResource, fetchPractitionerSchedule, type PractitionerAppointment } from "@/lib/appointments/workspace/practitioner-queries";
import { StatusBadge, PatientTypeBadge, RescheduledBadge, LateIndicator } from "../status-badge";
import { Countdown } from "./countdown";
import { QuickActions } from "./quick-actions";

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function AppointmentRow({ appointment }: { appointment: PractitionerAppointment }) {
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium text-zinc-900">
            {formatTime(appointment.startsAt)} · {appointment.contactName ?? "Unknown patient"}
          </p>
          <StatusBadge status={appointment.status} />
          <PatientTypeBadge patientType={appointment.patientType} />
          <RescheduledBadge show={appointment.wasRescheduled} />
          <LateIndicator show={appointment.isLate} />
        </div>
        <p className="mt-0.5 text-sm text-zinc-500">{appointment.serviceName}</p>
        {appointment.notes && <p className="mt-1 rounded-lg bg-zinc-50 px-2 py-1 text-sm text-zinc-600">{appointment.notes}</p>}
      </div>
      {appointment.status === "confirmed" && <QuickActions appointmentId={appointment.id} />}
    </li>
  );
}

export default async function MySchedulePage() {
  const business = await resolveActiveBusinessOrRedirect();
  const userResult = await requireUser();
  if (!userResult.ok) redirect("/sign-in");

  const supabase = await createClient();
  const resource = await fetchLinkedResource(supabase, business.businessId, userResult.value.userId);

  if (!resource) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-200 p-8 text-center">
        <p className="text-sm text-zinc-600">
          Your account isn&apos;t linked to a practitioner yet. Ask an owner or admin to link you from{" "}
          <Link href="/appointments/resources" className="underline">
            Resources
          </Link>
          .
        </p>
      </div>
    );
  }

  const schedule = await fetchPractitionerSchedule(supabase, business.businessId, resource.id);
  const laterToday = schedule.today.filter((a) => a.id !== schedule.nextAppointment?.id);
  const upcomingBeyondToday = schedule.upcoming.filter((a) => !schedule.today.some((t) => t.id === a.id));

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-lg font-semibold text-zinc-900">My schedule</h1>
        <p className="text-sm text-zinc-500">
          {resource.name}
          {resource.title ? ` · ${resource.title}` : ""}
        </p>
      </header>

      {schedule.nextAppointment && (
        <section className="rounded-xl border border-zinc-900 bg-zinc-900 p-5 text-white">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Next patient</p>
          <p className="mt-1 text-lg font-semibold">{schedule.nextAppointment.contactName ?? "Unknown patient"}</p>
          <p className="text-sm text-zinc-300">
            {schedule.nextAppointment.serviceName} · {formatDateTime(schedule.nextAppointment.startsAt)}
          </p>
          <p className="mt-2 text-sm font-medium text-emerald-400">
            <Countdown targetIso={schedule.nextAppointment.startsAt} />
          </p>
        </section>
      )}

      <section>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Today</p>
        {laterToday.length === 0 ? (
          <p className="text-sm text-zinc-400">Nothing else scheduled today.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {laterToday.map((a) => (
              <AppointmentRow key={a.id} appointment={a} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Upcoming</p>
        {upcomingBeyondToday.length === 0 ? (
          <p className="text-sm text-zinc-400">No upcoming appointments in the next two weeks.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {upcomingBeyondToday.map((a) => (
              <AppointmentRow key={a.id} appointment={a} />
            ))}
          </ul>
        )}
      </section>

      {schedule.recentCancellations.length > 0 && (
        <section>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Recent cancellations</p>
          <ul className="flex flex-col gap-1.5 text-sm text-zinc-600">
            {schedule.recentCancellations.map((c) => (
              <li key={c.appointmentId} className="flex justify-between rounded-lg bg-zinc-50 px-3 py-2">
                <span>{c.contactName ?? "Unknown patient"}</span>
                <span className="text-xs text-zinc-400">{formatDateTime(c.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
