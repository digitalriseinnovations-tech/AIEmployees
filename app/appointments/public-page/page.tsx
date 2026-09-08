import { headers } from "next/headers";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { computeAppointmentReadiness } from "@/lib/appointments/readiness";
import { BusinessProfileForm } from "./business-profile-form";
import { CopyLinkButton } from "./copy-link-button";
import { FormPageHeader, Card, SectionHeader } from "../_components/ui";

/** Same derivation as lib/appointments/actions/public-booking.ts's resolveOrigin() -- real request headers, so the shown link is always correct for whichever environment (local dev vs the real production domain) is actually serving this page, never a hardcoded host. */
async function resolveOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export default async function PublicBookingPageConfig() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: businessRow } = await supabase
    .from("businesses")
    .select("description, logo_url")
    .eq("id", business.businessId)
    .maybeSingle();

  const readiness = await computeAppointmentReadiness(supabase, business.businessId);
  const origin = await resolveOrigin();
  const bookingPath = `/book/${business.businessSlug}`;
  const aiPath = `/book/${business.businessSlug}/assistant`;
  const bookingUrl = `${origin}${bookingPath}`;
  const aiUrl = `${origin}${aiPath}`;

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <FormPageHeader title="Public booking" backHref="/appointments" backLabel="Back to configuration" />
      <p className="-mt-2 text-sm text-zinc-500">
        Share these with patients once your clinic is Ready (services, a connected practitioner, and availability configured).
      </p>

      {readiness.status !== "ready" && (
        <Card className="bg-amber-50">
          <p className="text-sm text-amber-800">
            Finish configuration first — see the checklist on the{" "}
            <Link href="/appointments" className="underline">
              overview page
            </Link>
            .
          </p>
        </Card>
      )}

      <Card>
        <SectionHeader title="Booking page" />
        <p className="-mt-2 text-sm text-zinc-500">Structured, step-by-step booking.</p>
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-zinc-50 p-3">
          <code className="min-w-0 flex-1 truncate text-sm text-zinc-700">{bookingUrl}</code>
          <CopyLinkButton url={bookingUrl} />
        </div>
        {readiness.status === "ready" && (
          <Link href={bookingPath} target="_blank" className="mt-2 inline-block text-sm font-medium text-zinc-900 underline">
            Open booking page &rarr;
          </Link>
        )}
      </Card>

      <Card>
        <SectionHeader title="AI Receptionist" />
        <p className="-mt-2 text-sm text-zinc-500">Patients can book by chatting instead.</p>
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-zinc-50 p-3">
          <code className="min-w-0 flex-1 truncate text-sm text-zinc-700">{aiUrl}</code>
          <CopyLinkButton url={aiUrl} />
        </div>
        {readiness.status === "ready" && (
          <Link href={aiPath} target="_blank" className="mt-2 inline-block text-sm font-medium text-zinc-900 underline">
            Open AI Receptionist &rarr;
          </Link>
        )}
      </Card>

      <Card>
        <SectionHeader title="Branding" />
        <BusinessProfileForm
          existingDescription={businessRow?.description ?? null}
          existingLogoUrl={businessRow?.logo_url ?? null}
          canEdit={canEditConfiguration(business.role)}
        />
      </Card>
    </div>
  );
}
