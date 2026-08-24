import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { listIanaTimeZones } from "@/lib/appointments/timezones";
import { LocationForm } from "./location-form";
import { FormPageHeader, Card } from "../_components/ui";

export default async function LocationConfigPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: location } = await supabase
    .from("locations")
    .select("id, name, timezone, address, phone")
    .eq("business_id", business.businessId)
    .maybeSingle();

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <FormPageHeader title="Location & timezone" backHref="/appointments" backLabel="Back to configuration" />
      <p className="-mt-2 text-sm text-zinc-500">
        Appointment AI supports one location for this business. The timezone here is the source of truth for every weekly availability rule.
      </p>
      <Card>
        <LocationForm existingLocation={location ?? null} timeZones={listIanaTimeZones()} canEdit={canEditConfiguration(business.role)} />
      </Card>
    </div>
  );
}
