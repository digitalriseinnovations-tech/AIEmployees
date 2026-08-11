import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { fetchPatientProfile } from "@/lib/appointments/workspace/patient-profile";

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default async function PatientProfilePage({ params }: { params: Promise<{ contactId: string }> }) {
  const business = await resolveActiveBusinessOrRedirect();
  const { contactId } = await params;
  const supabase = await createClient();

  const profile = await fetchPatientProfile(supabase, business.businessId, contactId);
  if (!profile) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/appointments/workspace/appointments" className="text-sm text-zinc-500 hover:text-zinc-800">
          &larr; Back to appointments
        </Link>
        <div className="mt-1 flex items-center gap-2">
          <h1 className="text-lg font-semibold text-zinc-900">{profile.name}</h1>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
              profile.isReturningPatient ? "bg-zinc-100 text-zinc-600" : "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200"
            }`}
          >
            {profile.isReturningPatient ? "Returning patient" : "New patient"}
          </span>
        </div>
        <p className="mt-0.5 text-sm text-zinc-500">
          {profile.email ?? "No email"} {profile.phone ? `· ${profile.phone}` : ""}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Total appointments", value: profile.totalAppointments },
          { label: "Cancelled", value: profile.cancelledCount },
          { label: "No-shows", value: profile.noShowCount },
          { label: "Preferred practitioner", value: profile.preferredPractitioner?.resourceName ?? "—" },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="text-xl font-semibold text-zinc-900">{card.value}</p>
            <p className="mt-0.5 text-sm text-zinc-500">{card.label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <section className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Last appointment</p>
          {profile.lastAppointment ? (
            <>
              <p className="font-medium text-zinc-900">{profile.lastAppointment.serviceName}</p>
              <p className="text-sm text-zinc-500">
                with {profile.lastAppointment.resourceName} · {formatDateTime(profile.lastAppointment.startsAt)}
              </p>
            </>
          ) : (
            <p className="text-sm text-zinc-400">No past appointments.</p>
          )}
        </section>
        <section className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Next appointment</p>
          {profile.nextAppointment ? (
            <>
              <p className="font-medium text-zinc-900">{profile.nextAppointment.serviceName}</p>
              <p className="text-sm text-zinc-500">
                with {profile.nextAppointment.resourceName} · {formatDateTime(profile.nextAppointment.startsAt)}
              </p>
            </>
          ) : (
            <p className="text-sm text-zinc-400">Nothing scheduled.</p>
          )}
        </section>
      </div>

      {profile.preferredService && (
        <p className="text-sm text-zinc-500">
          Preferred service: <span className="font-medium text-zinc-700">{profile.preferredService.serviceName}</span>
        </p>
      )}
    </div>
  );
}
