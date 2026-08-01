"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser, listAccessibleBusinesses } from "@/lib/auth/tenant-context";
import { upsertServiceInternal, setServiceActiveInternal, type ServiceActionResult } from "./services-internal";

async function resolveBusinessOrRedirect() {
  const userResult = await requireUser();
  if (!userResult.ok) redirect("/sign-in");

  const accessible = await listAccessibleBusinesses();
  if (!accessible.ok || accessible.value.length === 0) redirect("/onboarding/create-business");
  return accessible.value[0];
}

export async function upsertServiceAction(
  _prevState: ServiceActionResult | null,
  formData: FormData,
): Promise<ServiceActionResult> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();
  const serviceId = formData.get("serviceId");

  const result = await upsertServiceInternal(supabase, business.businessId, {
    serviceId: typeof serviceId === "string" && serviceId.length > 0 ? serviceId : null,
    name: formData.get("name"),
    durationMinutes: formData.get("durationMinutes"),
    bufferBeforeMinutes: formData.get("bufferBeforeMinutes"),
    bufferAfterMinutes: formData.get("bufferAfterMinutes"),
  });

  if (result.ok) {
    revalidatePath("/appointments/services");
    revalidatePath("/appointments");
    revalidatePath("/");
  }
  return result;
}

export async function setServiceActiveAction(serviceId: string, isActive: boolean): Promise<ServiceActionResult> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();

  const result = await setServiceActiveInternal(supabase, business.businessId, serviceId, isActive);

  if (result.ok) {
    revalidatePath("/appointments/services");
    revalidatePath("/appointments");
    revalidatePath("/");
  }
  return result;
}
