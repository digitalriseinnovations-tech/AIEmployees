import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { computeAppointmentReadiness } from "@/lib/appointments/readiness";
import { BusinessProfileForm } from "./business-profile-form";

export default async function PublicBookingPageConfig() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: businessRow } = await supabase
    .from("businesses")
    .select("description, logo_url")
    .eq("id", business.businessId)
    .maybeSingle();

  const readiness = await computeAppointmentReadiness(supabase, business.businessId);
  const publicPath = `/book/${business.businessSlug}`;

  return (
    <main className="mx-auto flex max-w-lg flex-col gap-6 p-8">
      <Link href="/appointments" className="text-sm underline">
        &larr; Back to configuration
      </Link>
      <h1 className="text-xl font-semibold">Public booking page</h1>
      <p className="text-sm text-zinc-600">
        Patients can book directly at this address once your clinic is Ready (services, a connected
        practitioner, and availability configured).
      </p>

      <div className="rounded-lg border bg-zinc-50 p-4 text-sm">
        <p className="font-medium">Your public booking link</p>
        <code className="mt-1 block break-all text-zinc-700">{publicPath}</code>
        {readiness.status === "ready" ? (
          <Link href={publicPath} target="_blank" className="mt-2 inline-block text-sm underline">
            View your public booking page &rarr;
          </Link>
        ) : (
          <p className="mt-2 text-xs text-amber-700">
            Finish configuration first — see the checklist on the{" "}
            <Link href="/appointments" className="underline">
              overview page
            </Link>
            .
          </p>
        )}
      </div>

      <BusinessProfileForm
        existingDescription={businessRow?.description ?? null}
        existingLogoUrl={businessRow?.logo_url ?? null}
        canEdit={canEditConfiguration(business.role)}
      />
    </main>
  );
}
