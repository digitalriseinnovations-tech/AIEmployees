"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser, listAccessibleBusinesses } from "@/lib/auth/tenant-context";
import { upsertLocationInternal, type LocationActionResult } from "./location-internal";

/**
 * Single MVP location, create-or-update. business_id is NEVER read from
 * form data -- it is always the caller's own server-resolved active
 * business. See location-internal.ts for the actual logic and role check.
 */
export async function upsertLocationAction(
  _prevState: LocationActionResult | null,
  formData: FormData,
): Promise<LocationActionResult> {
  const userResult = await requireUser();
  if (!userResult.ok) redirect("/sign-in");

  const accessible = await listAccessibleBusinesses();
  if (!accessible.ok || accessible.value.length === 0) redirect("/onboarding/create-business");
  const business = accessible.value[0];

  const supabase = await createClient();
  const locationId = formData.get("locationId");

  const result = await upsertLocationInternal(supabase, business.businessId, {
    locationId: typeof locationId === "string" && locationId.length > 0 ? locationId : null,
    name: formData.get("name"),
    timezone: formData.get("timezone"),
    address: formData.get("address"),
    phone: formData.get("phone"),
  });

  if (result.ok) {
    revalidatePath("/appointments/location");
    revalidatePath("/appointments");
    revalidatePath("/");
  }
  return result;
}
