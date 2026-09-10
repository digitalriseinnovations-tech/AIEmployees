import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { computeAppointmentReadiness } from "@/lib/appointments/readiness";
import { PageHeader, Card, Badge, LinkButton } from "./_components/ui";

/**
 * T-014 Sprint A: presentation only -- every boolean and every "ready to go
 * live" decision here still comes straight from computeAppointmentReadiness
 * (lib/appointments/readiness.ts, unchanged) and the same real
 * hasAnyAppointment check T-014's own Phase 2 added. This file only decides
 * how to SHOW that already-true data as one ordered journey with a single
 * next action, never a new completion signal of its own.
 */

type StepStatus = "completed" | "next" | "not_yet_ready";

type Step = {
  key: string;
  label: string;
  description: string;
  href: string;
  complete: boolean;
};

function StatusPill({ status }: { status: StepStatus }) {
  if (status === "completed") return <Badge tone="emerald">Completed</Badge>;
  if (status === "next") return <Badge tone="indigo">Next step</Badge>;
  return <Badge tone="zinc">Not yet ready</Badge>;
}

function StepRow({ step, status, index }: { step: Step; status: StepStatus; index: number }) {
  const content = (
    <div className="flex items-center gap-4 px-5 py-4">
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
          status === "completed"
            ? "bg-emerald-100 text-emerald-700"
            : status === "next"
              ? "bg-indigo-600 text-white"
              : "bg-zinc-100 text-zinc-400"
        }`}
      >
        {status === "completed" ? "✓" : index + 1}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-medium ${status === "not_yet_ready" ? "text-zinc-400" : "text-zinc-900"}`}>{step.label}</p>
        <p className={`mt-0.5 text-sm ${status === "not_yet_ready" ? "text-zinc-300" : "text-zinc-500"}`}>{step.description}</p>
      </div>
      <StatusPill status={status} />
    </div>
  );

  if (status === "not_yet_ready") {
    return <div className="cursor-default opacity-70">{content}</div>;
  }
  return (
    <Link href={step.href} className="block transition-colors hover:bg-zinc-50">
      {content}
    </Link>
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

  const c = readiness.checklist;
  const practitionersComplete = c.hasActiveResource && c.hasCapabilityMapping;
  const practitionersDescription = !c.hasActiveResource
    ? "Add at least one practitioner patients can be booked with."
    : !c.hasCapabilityMapping
      ? "Connect a practitioner to at least one service."
      : "At least one practitioner is ready to take bookings.";

  const steps: Step[] = [
    {
      key: "location",
      label: "Clinic details",
      description: c.hasActiveLocation ? "Your location and timezone are set." : "Add your clinic's location and timezone.",
      href: "/appointments/location",
      complete: c.hasActiveLocation,
    },
    {
      key: "services",
      label: "Services",
      description: c.hasActiveService ? "At least one service is ready to book." : "Add at least one service patients can book.",
      href: "/appointments/services",
      complete: c.hasActiveService,
    },
    {
      key: "practitioners",
      label: "Practitioners",
      description: practitionersDescription,
      href: "/appointments/resources",
      complete: practitionersComplete,
    },
    {
      key: "availability",
      label: "Availability",
      description: c.hasValidAvailability ? "Weekly availability is configured." : "Set weekly availability for a bookable practitioner.",
      href: "/appointments/availability",
      complete: c.hasValidAvailability,
    },
    {
      key: "test-booking",
      label: "Test booking",
      description: hasAnyAppointment ? "A real booking has been made." : "Make one real booking to prove the whole flow works.",
      href: "/appointments/public-page",
      complete: hasAnyAppointment,
    },
    {
      key: "go-live",
      label: "Go live",
      description: readyToGoLive ? "Your clinic is ready to accept real patients." : "Complete the steps above to go live.",
      href: "/appointments/public-page",
      complete: readyToGoLive,
    },
  ];

  const nextStepIndex = steps.findIndex((s) => !s.complete);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Set up Appointment AI"
        description={readyToGoLive ? `${business.businessName} is ready to accept real patients.` : "A few steps to get your clinic ready."}
      />

      <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg ${
              readyToGoLive ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
            }`}
            aria-hidden="true"
          >
            {readyToGoLive ? "✓" : "◐"}
          </span>
          <div>
            <p className="text-sm font-semibold text-zinc-900">{readyToGoLive ? "Ready to go live" : "Setting up"}</p>
            <p className="text-sm text-zinc-500">
              {readyToGoLive
                ? "Patients can find and book with your clinic."
                : `${steps.filter((s) => s.complete).length} of ${steps.length} steps complete.`}
            </p>
          </div>
        </div>
        {nextStepIndex !== -1 && (
          <LinkButton href={steps[nextStepIndex].href} className="self-start sm:self-auto">
            Continue: {steps[nextStepIndex].label}
          </LinkButton>
        )}
      </Card>

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
        <ul className="divide-y divide-zinc-100">
          {steps.map((step, index) => {
            const status: StepStatus = step.complete ? "completed" : index === nextStepIndex ? "next" : "not_yet_ready";
            return (
              <li key={step.key}>
                <StepRow step={step} status={status} index={index} />
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
