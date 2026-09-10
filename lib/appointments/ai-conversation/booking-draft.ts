/**
 * T-014.4: the deterministic "is there enough real information to book"
 * check. Live evidence (tool_debug from T-014.3's own attempts) showed the
 * model repeatedly failing to reconstruct a COMPLETE confirm_booking call
 * from memory alone once a field (patientType, the selected slot) had been
 * established several turns earlier and wasn't restated verbatim -- the
 * whole call was rejected as invalid_arguments, and the model gave up
 * rather than retrying with just the missing piece.
 *
 * This module fixes that by accumulating every field the model has EVER
 * validly supplied into a small draft persisted on the conversation
 * (ai_conversations.gathered_fields.bookingDraft, the same jsonb blob
 * lastServiceId already lives in -- no new column). The model still must
 * call confirm_booking to trigger anything (never auto-booked, never a
 * fabricated confirmation) -- this only stops a real, previously-supplied
 * field from being lost because the model didn't happen to repeat it.
 *
 * required fields intentionally mirror confirm_booking's EXISTING zod
 * schema (tools.ts) exactly -- no new requirement invented, none dropped.
 */

export type BookingDraft = {
  practitionerId?: string;
  startsAt?: string;
  patientType?: "new_patient" | "existing_patient";
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
};

const REQUIRED_FIELDS = ["practitionerId", "startsAt", "patientType", "contactName", "contactEmail"] as const satisfies readonly (keyof BookingDraft)[];

/** Only overwrites a field when the incoming call actually supplied it -- never lets an omitted field erase a previously-confirmed value. */
export function mergeBookingDraft(existing: BookingDraft, incoming: Partial<BookingDraft>): BookingDraft {
  const merged: BookingDraft = { ...existing };
  for (const key of Object.keys(incoming) as (keyof BookingDraft)[]) {
    const value = incoming[key];
    if (value !== undefined) merged[key] = value as never;
  }
  return merged;
}

export function missingBookingFields(draft: BookingDraft): (keyof BookingDraft)[] {
  return REQUIRED_FIELDS.filter((field) => draft[field] === undefined);
}

export function isBookingReady(draft: BookingDraft): boolean {
  return missingBookingFields(draft).length === 0;
}
