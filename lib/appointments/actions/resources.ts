"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser, listAccessibleBusinesses } from "@/lib/auth/tenant-context";
import {
  upsertResourceInternal,
  setResourceActiveInternal,
  setResourceServiceCapabilityInternal,
  uploadPractitionerPhotoInternal,
  removePractitionerPhotoInternal,
  type ResourceActionResult,
  type PhotoActionResult,
} from "./resources-internal";

async function resolveBusinessOrRedirect() {
  const userResult = await requireUser();
  if (!userResult.ok) redirect("/sign-in");

  const accessible = await listAccessibleBusinesses();
  if (!accessible.ok || accessible.value.length === 0) redirect("/onboarding/create-business");
  return accessible.value[0];
}

export async function upsertResourceAction(
  _prevState: ResourceActionResult | null,
  formData: FormData,
): Promise<ResourceActionResult> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();
  const resourceId = formData.get("resourceId");
  const isUpdate = typeof resourceId === "string" && resourceId.length > 0;

  const result = await upsertResourceInternal(supabase, business.businessId, {
    resourceId: isUpdate ? resourceId : null,
    name: formData.get("name"),
    resourceType: formData.get("resourceType"),
    title: formData.get("title"),
    specialty: formData.get("specialty"),
    bio: formData.get("bio"),
    qualifications: formData.get("qualifications"),
    languages: formData.get("languages"),
    areasOfFocus: formData.get("areasOfFocus"),
    linkedUserId: formData.get("linkedUserId"),
  });

  if (!result.ok) return result;

  revalidatePath("/appointments/resources");
  revalidatePath("/appointments");
  revalidatePath("/");

  if (!isUpdate && result.resourceId) {
    // A freshly created resource has no capability mapping yet -- send the
    // caller straight to its edit page (same pattern as
    // createBusinessAction's post-success redirect).
    redirect(`/appointments/resources/${result.resourceId}/edit`);
  }
  return result;
}

export async function setResourceActiveAction(resourceId: string, isActive: boolean): Promise<ResourceActionResult> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();

  const result = await setResourceActiveInternal(supabase, business.businessId, resourceId, isActive);

  if (result.ok) {
    revalidatePath("/appointments/resources");
    revalidatePath("/appointments");
    revalidatePath("/");
  }
  return result;
}

export async function uploadPractitionerPhotoAction(resourceId: string, file: File): Promise<PhotoActionResult> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();

  const result = await uploadPractitionerPhotoInternal(supabase, business.businessId, resourceId, file);

  if (result.ok) {
    revalidatePath(`/appointments/resources/${resourceId}/edit`);
    revalidatePath("/appointments/resources");
    revalidatePath("/");
  }
  return result;
}

export async function removePractitionerPhotoAction(resourceId: string): Promise<PhotoActionResult> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();

  const result = await removePractitionerPhotoInternal(supabase, business.businessId, resourceId);

  if (result.ok) {
    revalidatePath(`/appointments/resources/${resourceId}/edit`);
    revalidatePath("/appointments/resources");
    revalidatePath("/");
  }
  return result;
}

export async function setResourceServiceCapabilityAction(
  resourceId: string,
  serviceId: string,
  enabled: boolean,
): Promise<ResourceActionResult> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();

  const result = await setResourceServiceCapabilityInternal(
    supabase,
    business.businessId,
    resourceId,
    serviceId,
    enabled,
  );

  if (result.ok) {
    revalidatePath("/appointments/resources");
    revalidatePath("/appointments");
    revalidatePath("/");
  }
  return result;
}
