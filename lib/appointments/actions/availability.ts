"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser, listAccessibleBusinesses } from "@/lib/auth/tenant-context";
import {
  addAvailabilityRuleInternal,
  removeAvailabilityRuleInternal,
  type AvailabilityActionResult,
} from "./availability-internal";

async function resolveBusinessOrRedirect() {
  const userResult = await requireUser();
  if (!userResult.ok) redirect("/sign-in");

  const accessible = await listAccessibleBusinesses();
  if (!accessible.ok || accessible.value.length === 0) redirect("/onboarding/create-business");
  return accessible.value[0];
}

export async function addAvailabilityRuleAction(
  _prevState: AvailabilityActionResult | null,
  formData: FormData,
): Promise<AvailabilityActionResult> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();

  const result = await addAvailabilityRuleInternal(supabase, business.businessId, {
    resourceId: formData.get("resourceId"),
    dayOfWeek: formData.get("dayOfWeek"),
    startTime: formData.get("startTime"),
    endTime: formData.get("endTime"),
  });

  if (result.ok) {
    revalidatePath("/appointments/availability");
    revalidatePath("/appointments");
    revalidatePath("/");
  }
  return result;
}

export async function removeAvailabilityRuleAction(ruleId: string): Promise<AvailabilityActionResult> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();

  const result = await removeAvailabilityRuleInternal(supabase, business.businessId, ruleId);

  if (result.ok) {
    revalidatePath("/appointments/availability");
    revalidatePath("/appointments");
    revalidatePath("/");
  }
  return result;
}
