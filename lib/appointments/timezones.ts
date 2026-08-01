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
