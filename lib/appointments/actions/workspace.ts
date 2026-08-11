"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser, listAccessibleBusinesses } from "@/lib/auth/tenant-context";
import {
  markAppointmentCompleted,
  markAppointmentNoShow,
  cancelAppointment,
  requestAppointmentReschedule,
  type BookingResult,
  type CompleteResult,
  type NoShowResult,
  type CancelResult,
  type RescheduleResult,
  type PatientType,
} from "@/lib/appointments/booking";
import {
  createManualAppointmentInternal,
  searchContactsInternal,
  type ManualBookingResult,
  type ContactSearchResult,
} from "./manual-booking-internal";

async function resolveBusinessOrRedirect() {
  const userResult = await requireUser();
  if (!userResult.ok) redirect("/sign-in");

  const accessible = await listAccessibleBusinesses();
  if (!accessible.ok || accessible.value.length === 0) redirect("/onboarding/create-business");
  return accessible.value[0];
}

function revalidateWorkspace() {
  revalidatePath("/appointments/workspace");
  revalidatePath("/appointments/workspace/calendar");
  revalidatePath("/appointments/workspace/appointments");
  revalidatePath("/appointments/workspace/my-schedule");
}

export async function markCompletedAction(appointmentId: string): Promise<BookingResult<CompleteResult>> {
  await resolveBusinessOrRedirect(); // authenticated-user guard only -- markAppointmentCompleted's RPC derives business_id from the appointment itself
  const supabase = await createClient();
  const result = await markAppointmentCompleted(supabase, { appointmentId });
  if (result.ok) revalidateWorkspace();
  return result;
}

export async function markNoShowAction(appointmentId: string): Promise<BookingResult<NoShowResult>> {
  await resolveBusinessOrRedirect();
  const supabase = await createClient();
  const result = await markAppointmentNoShow(supabase, { appointmentId });
  if (result.ok) revalidateWorkspace();
  return result;
}

export async function cancelAppointmentWorkspaceAction(
  appointmentId: string,
  reason?: string,
): Promise<BookingResult<CancelResult>> {
  await resolveBusinessOrRedirect();
  const supabase = await createClient();
  const result = await cancelAppointment(supabase, { appointmentId, reason });
  if (result.ok) revalidateWorkspace();
  return result;
}

export async function rescheduleAppointmentWorkspaceAction(
  appointmentId: string,
  newStartsAt: string,
): Promise<BookingResult<RescheduleResult>> {
  await resolveBusinessOrRedirect();
  const supabase = await createClient();
  const result = await requestAppointmentReschedule(supabase, { appointmentId, newStartsAt });
  if (result.ok) revalidateWorkspace();
  return result;
}

export async function createManualAppointmentAction(
  _prevState: ManualBookingResult | null,
  formData: FormData,
): Promise<ManualBookingResult> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();

  const existingContactId = formData.get("existingContactId");
  const newContactName = formData.get("newContactName");
  const patientType = formData.get("patientType");
  const note = formData.get("note");

  const result = await createManualAppointmentInternal(supabase, business.businessId, {
    serviceId: String(formData.get("serviceId") ?? ""),
    resourceId: String(formData.get("resourceId") ?? ""),
    startsAt: String(formData.get("startsAt") ?? ""),
    patientType: patientType === "new_patient" || patientType === "existing_patient" ? (patientType as PatientType) : undefined,
    existingContactId: typeof existingContactId === "string" && existingContactId.length > 0 ? existingContactId : undefined,
    newContact:
      typeof newContactName === "string" && newContactName.length > 0
        ? { name: newContactName, email: formData.get("newContactEmail"), phone: formData.get("newContactPhone") }
        : undefined,
    note: typeof note === "string" && note.length > 0 ? note : undefined,
  });

  if (result.ok) revalidateWorkspace();
  return result;
}

export async function searchContactsAction(query: string): Promise<ContactSearchResult[]> {
  const business = await resolveBusinessOrRedirect();
  const supabase = await createClient();
  return searchContactsInternal(supabase, business.businessId, query);
}
