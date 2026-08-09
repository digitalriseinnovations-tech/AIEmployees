import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { requireTenantContextInternal } from "@/lib/auth/tenant-context-internal";
import { holdAppointmentSlot, confirmAppointmentHold, type PatientType } from "@/lib/appointments/booking";

type Client = SupabaseClient<Database>;

export type ManualBookingResult =
  | { ok: true; appointmentId: string; contactId: string; correlationId: string }
  | { ok: false; reason: string; correlationId?: string; fieldErrors?: { newContactName?: string } };

const newContactSchema = z.object({
  name: z.string().trim().min(1, "Patient name is required"),
  email: z.string().trim().email().optional().or(z.literal("")),
  phone: z.string().trim().optional(),
});

/**
 * The Clinic Workspace's manual booking flow -- staff select a service,
 * a practitioner (or "any available", resolved by the caller via
 * computeAvailableSlots before this is called), a real time, identify the
 * patient (existing contact or a new one), an optional patient type, and
 * an optional non-clinical note.
 *
 * Deliberately orchestrates the EXISTING lib/appointments/booking.ts
 * functions (holdAppointmentSlot, confirmAppointmentHold) rather than
 * reimplementing any booking logic -- the only genuinely new step here is
 * resolving/creating the contact, since the booking engine itself was
 * already complete as of T-006.
 */
export async function createManualAppointmentInternal(
  supabase: Client,
  businessId: string,
  input: {
    serviceId: string;
    resourceId: string;
    startsAt: string;
    patientType?: PatientType;
    existingContactId?: string;
    newContact?: { name: unknown; email?: unknown; phone?: unknown };
    note?: string;
    sourceChannel?: string;
  },
): Promise<ManualBookingResult> {
  // No allowedRoles restriction: matches booking.ts's own philosophy --
  // booking is an operational action available to any active member, not
  // just owner/admin (docs/appointment-ai/03-DATA-MODEL.md). The
  // hold/confirm RPCs this function calls also independently re-check
  // membership themselves; this is a fast, clean fail before doing any
  // contact-resolution work.
  const authz = await requireTenantContextInternal(businessId, supabase);
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  let contactId: string;

  if (input.existingContactId) {
    const { data: contact } = await supabase
      .from("contacts")
      .select("id")
      .eq("id", input.existingContactId)
      .eq("business_id", businessId)
      .maybeSingle();
    if (!contact) return { ok: false, reason: "invalid_request" };
    contactId = contact.id;
  } else if (input.newContact) {
    const parsed = newContactSchema.safeParse({
      name: input.newContact.name,
      email: input.newContact.email,
      phone: input.newContact.phone,
    });
    if (!parsed.success) {
      return { ok: false, reason: "invalid_request", fieldErrors: { newContactName: parsed.error.flatten().fieldErrors.name?.[0] } };
    }
    const { data: created, error } = await supabase
      .from("contacts")
      .insert({
        business_id: businessId,
        name: parsed.data.name,
        email: parsed.data.email || null,
        phone: parsed.data.phone || null,
      })
      .select("id")
      .single();
    if (error || !created) return { ok: false, reason: "server_error" };
    contactId = created.id;
  } else {
    return { ok: false, reason: "invalid_request" };
  }

  const holdResult = await holdAppointmentSlot(supabase, {
    businessId,
    serviceId: input.serviceId,
    resourceId: input.resourceId,
    startsAt: input.startsAt,
    sourceChannel: input.sourceChannel ?? "phone",
    patientType: input.patientType,
    notes: input.note,
  });
  if (!holdResult.ok) return { ok: false, reason: holdResult.reason, correlationId: holdResult.correlationId };

  const confirmResult = await confirmAppointmentHold(supabase, {
    appointmentId: holdResult.value.appointmentId,
    contactId,
    correlationId: holdResult.correlationId,
  });
  if (!confirmResult.ok) return { ok: false, reason: confirmResult.reason, correlationId: confirmResult.correlationId };

  return {
    ok: true,
    appointmentId: confirmResult.value.appointmentId,
    contactId,
    correlationId: confirmResult.correlationId,
  };
}

export type ContactSearchResult = { id: string; name: string; email: string | null; phone: string | null };

/** "Existing patient" search -- name/email/phone substring match, tenant-scoped. */
export async function searchContactsInternal(
  supabase: Client,
  businessId: string,
  query: string,
): Promise<ContactSearchResult[]> {
  if (query.trim().length === 0) return [];
  const { data } = await supabase
    .from("contacts")
    .select("id, name, email, phone")
    .eq("business_id", businessId)
    .or(`name.ilike.%${query}%,email.ilike.%${query}%,phone.ilike.%${query}%`)
    .order("name")
    .limit(10);
  return data ?? [];
}
