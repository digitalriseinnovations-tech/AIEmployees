"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser, listAccessibleBusinesses } from "@/lib/auth/tenant-context";
import { upsertBusinessProfileInternal, type BusinessProfileActionResult } from "./business-profile-internal";

export async function upsertBusinessProfileAction(
  _prevState: BusinessProfileActionResult | null,
  formData: FormData,
): Promise<BusinessProfileActionResult> {
  const userResult = await requireUser();
  if (!userResult.ok) redirect("/sign-in");

  const accessible = await listAccessibleBusinesses();
  if (!accessible.ok || accessible.value.length === 0) redirect("/onboarding/create-business");
  const business = accessible.value[0];

  const supabase = await createClient();

  const result = await upsertBusinessProfileInternal(supabase, business.businessId, {
    description: formData.get("description"),
    logoUrl: formData.get("logoUrl"),
  });

  if (result.ok) {
    revalidatePath("/appointments/public-page");
    revalidatePath(`/book/${business.businessSlug}`);
  }
  return result;
}
