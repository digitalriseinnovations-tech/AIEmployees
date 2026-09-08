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

function ChecklistRow({ complete, label }: { complete: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2.5">
      <span
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] ${
          complete ? "bg-emerald-100 text-emerald-700" : "bg-zinc-100 text-zinc-400"
        }`}
        aria-hidden="true"
      >
        {complete ? "✓" : ""}
      </span>
      <span className={complete ? "text-zinc-700" : "text-zinc-500"}>{label}</span>
    </li>
  );
}

export default async function AppointmentAIOverviewPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();
  const readiness = await computeAppointmentReadiness(supabase, business.businessId);

  // "Test booking made" and "Ready to go live" extend the same real,
  // data-driven checklist (T-014 Phase 2) -- not a separate onboarding
  // engine, just two more honestly-computed rows alongside the existing
  // ones. hasAnyAppointment is real: at least one appointments row (of any
  // status) exists for this business, meaning someone has actually walked
  // a booking through end to end (structured or AI) at least once.
  const { data: anyAppointment } = await supabase
    .from("appointments")
    .select("id")
    .eq("business_id", business.businessId)
    .limit(1);
  const hasAnyAppointment = (anyAppointment?.length ?? 0) > 0;
  const readyToGoLive = readiness.status === "ready" && hasAnyAppointment;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Appointment AI configuration" description={business.businessName} />

      <Card>
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-zinc-700">Status:</p>
          <Badge tone={readyToGoLive ? "emerald" : "amber"}>{readyToGoLive ? "Ready to go live" : "Configuring"}</Badge>
        </div>
        <ul className="mt-4 flex flex-col gap-2 text-sm">
          {Object.entries(readiness.checklist).map(([key, complete]) => (
            <ChecklistRow key={key} complete={complete} label={CHECKLIST_LABELS[key] ?? key} />
          ))}
          <ChecklistRow complete={hasAnyAppointment} label="A test booking has been made" />
          <ChecklistRow complete={readyToGoLive} label="Ready to go live" />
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
