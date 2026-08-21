import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { listIanaTimeZones } from "@/lib/appointments/timezones";
import { BusinessSettingsForm } from "./settings-form";

export default async function WorkspaceSettingsPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: businessRow } = await supabase
    .from("businesses")
    .select("name, timezone")
    .eq("id", business.businessId)
    .maybeSingle();

  return (
    <div className="flex max-w-lg flex-col gap-6">
      <div>
        <h1 className="text-lg font-semibold text-zinc-900">Settings</h1>
        <p className="mt-1 text-sm text-zinc-500">Basic details for {business.businessName}.</p>
      </div>

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <BusinessSettingsForm
          businessName={businessRow?.name ?? business.businessName}
          timezone={businessRow?.timezone ?? "UTC"}
          timeZones={listIanaTimeZones()}
          canEdit={canEditConfiguration(business.role)}
        />
      </section>

      <section className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 text-sm">
        <p className="font-medium text-zinc-900">Looking for something else?</p>
        <ul className="mt-2 flex flex-col gap-1.5">
          <li>
            <Link href="/appointments/location" className="text-zinc-700 underline hover:text-zinc-900">
              Location &amp; availability timezone
            </Link>
          </li>
          <li>
            <Link href="/appointments/public-page" className="text-zinc-700 underline hover:text-zinc-900">
              Public booking page &amp; website connection
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
}
