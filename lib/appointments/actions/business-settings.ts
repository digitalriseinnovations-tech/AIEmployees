"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser, listAccessibleBusinesses } from "@/lib/auth/tenant-context";
import { updateBusinessSettingsInternal, type BusinessSettingsActionResult } from "./business-settings-internal";

/**
 * business_id is NEVER read from form data -- it is always the caller's
 * own server-resolved active business. See business-settings-internal.ts
 * for the actual logic and role check.
 */
export async function updateBusinessSettingsAction(
  _prevState: BusinessSettingsActionResult | null,
  formData: FormData,
): Promise<BusinessSettingsActionResult> {
  const userResult = await requireUser();
  if (!userResult.ok) return { ok: false, reason: "not_permitted" };

  const accessible = await listAccessibleBusinesses();
  if (!accessible.ok || accessible.value.length === 0) return { ok: false, reason: "not_permitted" };
  const business = accessible.value[0];

  const supabase = await createClient();
  const result = await updateBusinessSettingsInternal(supabase, business.businessId, {
    name: formData.get("name"),
    timezone: formData.get("timezone"),
  });

  if (result.ok) {
    revalidatePath("/appointments/workspace/settings");
    revalidatePath("/appointments/workspace");
    revalidatePath("/");
  }
  return result;
}
