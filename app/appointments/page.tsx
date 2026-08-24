import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { computeAppointmentReadiness } from "@/lib/appointments/readiness";
import { PageHeader, Card, Badge } from "./_components/ui";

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
    <div className="flex flex-col gap-6">
      <PageHeader title="Appointment AI configuration" description={business.businessName} />

      <Card>
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-zinc-700">Status:</p>
          <Badge tone={readiness.status === "ready" ? "emerald" : "amber"}>{readiness.status === "ready" ? "Ready" : "Configuring"}</Badge>
        </div>
        <ul className="mt-4 flex flex-col gap-2 text-sm">
          {Object.entries(readiness.checklist).map(([key, complete]) => (
            <li key={key} className="flex items-center gap-2.5">
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] ${
                  complete ? "bg-emerald-100 text-emerald-700" : "bg-zinc-100 text-zinc-400"
                }`}
                aria-hidden="true"
              >
                {complete ? "✓" : ""}
              </span>
              <span className={complete ? "text-zinc-700" : "text-zinc-500"}>{CHECKLIST_LABELS[key] ?? key}</span>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {[
          { href: "/appointments/location", label: "Location & timezone" },
          { href: "/appointments/services", label: "Services" },
          { href: "/appointments/resources", label: "Practitioners" },
          { href: "/appointments/availability", label: "Weekly availability" },
          { href: "/appointments/public-page", label: "Public booking page" },
        ].map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="rounded-xl border border-zinc-200 bg-white p-4 text-sm font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50"
          >
            {link.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
