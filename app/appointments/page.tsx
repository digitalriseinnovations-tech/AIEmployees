import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { computeAppointmentReadiness } from "@/lib/appointments/readiness";

const CHECKLIST_LABELS: Record<string, string> = {
  hasActiveLocation: "An active location is configured",
  hasActiveService: "At least one active service exists",
  hasActiveResource: "At least one active resource exists",
  hasCapabilityMapping: "At least one resource is connected to a service",
  hasValidAvailability: "At least one bookable resource has weekly availability",
};

export default async function AppointmentAIOverviewPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();
  const readiness = await computeAppointmentReadiness(supabase, business.businessId);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 p-8">
      <header className="border-b pb-4">
        <Link href="/" className="text-sm underline">
          &larr; Back to workspace
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Appointment AI configuration</h1>
        <p className="text-sm text-zinc-500">{business.businessName}</p>
      </header>

      <section className="rounded-lg border p-6">
        <p className="text-sm font-medium">
          Status:{" "}
          <span className={readiness.status === "ready" ? "text-emerald-600" : "text-amber-600"}>
            {readiness.status === "ready" ? "Ready" : "Configuring"}
          </span>
        </p>
        <ul className="mt-4 flex flex-col gap-2 text-sm">
          {Object.entries(readiness.checklist).map(([key, complete]) => (
            <li key={key} className="flex items-center gap-2">
              <span aria-hidden="true">{complete ? "✅" : "⬜"}</span>
              <span className={complete ? "text-zinc-700" : "text-zinc-500"}>
                {CHECKLIST_LABELS[key] ?? key}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <nav className="grid grid-cols-2 gap-4">
        <Link href="/appointments/location" className="rounded border p-4 text-sm hover:bg-zinc-50">
          Location &amp; timezone
        </Link>
        <Link href="/appointments/services" className="rounded border p-4 text-sm hover:bg-zinc-50">
          Services
        </Link>
        <Link href="/appointments/resources" className="rounded border p-4 text-sm hover:bg-zinc-50">
          Resources
        </Link>
        <Link href="/appointments/availability" className="rounded border p-4 text-sm hover:bg-zinc-50">
          Weekly availability
        </Link>
        <Link href="/appointments/public-page" className="rounded border p-4 text-sm hover:bg-zinc-50">
          Public booking page
        </Link>
      </nav>
    </main>
  );
}
