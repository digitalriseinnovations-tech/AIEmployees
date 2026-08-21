/**
 * Real IANA timezone list, sourced from the JS engine itself
 * (Intl.supportedValuesOf), not a hand-maintained or hardcoded list. Used
 * both to populate the location form's selector and to validate the
 * submitted value server-side -- the clinic timezone must be an explicit,
 * deliberate choice, never silently inferred from the browser (per this
 * task's explicit "do not silently use the browser timezone" instruction).
 */
export function listIanaTimeZones(): string[] {
  if (typeof Intl.supportedValuesOf === "function") {
    return Intl.supportedValuesOf("timeZone");
  }
  // Fallback for an environment without Intl.supportedValuesOf: a real
  // timezone is still required, just not offered as a full dropdown list.
  return ["UTC"];
}

export function isValidIanaTimeZone(candidate: string): boolean {
  if (typeof candidate !== "string" || candidate.trim().length === 0) return false;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return true;
  } catch {
    return false;
  }
}

export type TimeZoneDisplayPreference = "business" | "visitor";

/**
 * Pure resolution for the "Business time / My local time" toggle shown on
 * the public booking and manage-booking pages. Falls back to the business
 * timezone whenever the visitor's timezone hasn't been detected yet (first
 * render, before the client-side effect runs) or is identical to the
 * business timezone (nothing meaningful to switch between).
 */
export function resolveDisplayTimeZone(
  preference: TimeZoneDisplayPreference,
  businessTimeZone: string,
  visitorTimeZone: string | null,
): string {
  if (preference === "visitor" && visitorTimeZone) return visitorTimeZone;
  return businessTimeZone;
}

/** Whether showing the toggle is worthwhile at all -- nothing to switch between otherwise. */
export function shouldOfferTimeZoneToggle(businessTimeZone: string, visitorTimeZone: string | null): boolean {
  return Boolean(visitorTimeZone) && visitorTimeZone !== businessTimeZone;
}
