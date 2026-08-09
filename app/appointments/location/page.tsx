import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { listIanaTimeZones } from "@/lib/appointments/timezones";
import { LocationForm } from "./location-form";

export default async function LocationConfigPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: location } = await supabase
    .from("locations")
    .select("id, name, timezone, address, phone")
    .eq("business_id", business.businessId)
    .maybeSingle();

  return (
    <main className="mx-auto flex max-w-lg flex-col gap-6 p-8">
      <Link href="/appointments" className="text-sm underline">
        &larr; Back to configuration
      </Link>
      <h1 className="text-xl font-semibold">Location &amp; timezone</h1>
      <p className="text-sm text-zinc-600">
        Appointment AI supports one location for this business. The timezone here is the source of
        truth for every weekly availability rule.
      </p>
      <LocationForm
        existingLocation={location ?? null}
        timeZones={listIanaTimeZones()}
        canEdit={canEditConfiguration(business.role)}
      />
    </main>
  );
}
