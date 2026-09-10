import type { AvailableSlot } from "../availability";

/**
 * Deterministic, timezone-aware resolution of the small, closed set of
 * relative-date/time phrases T-011 allows the AI to express structurally.
 * The model is never asked to produce a raw timestamp -- it picks from
 * these enums, and this module (plain date arithmetic, no AI involved)
 * turns that into a real search window and a real post-filter over
 * already-computed slots. Per the T-011 sprint review's safety design:
 * even a wrong resolution here can only ever narrow or miss real slots,
 * never fabricate one -- the actual booking write is independently
 * re-validated by the existing, unchanged booking RPCs regardless of
 * what this module decides.
 */

export type RelativeDate = "today" | "tomorrow" | "this_weekend" | "next_weekend";
export type DayOfWeek = "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";
export type TimeOfDay = "morning" | "afternoon" | "evening";

const DAY_NAMES: DayOfWeek[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

// Coarse, documented buckets -- not clinic-configured business hours (the
// real availability engine already only ever returns genuinely bookable
// slots; these bounds just narrow which of those real slots match "the
// patient said afternoon").
const TIME_OF_DAY_BOUNDS: Record<TimeOfDay, { afterMinutes: number; beforeMinutes: number }> = {
  morning: { afterMinutes: 0, beforeMinutes: 12 * 60 },
  afternoon: { afterMinutes: 12 * 60, beforeMinutes: 17 * 60 },
  evening: { afterMinutes: 17 * 60, beforeMinutes: 24 * 60 },
};

/** The clinic-timezone calendar date `instant` falls on, as a sortable "YYYY-MM-DD" key. */
export function localDateKey(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const y = parts.find((p) => p.type === "year")!.value;
  const m = parts.find((p) => p.type === "month")!.value;
  const d = parts.find((p) => p.type === "day")!.value;
  return `${y}-${m}-${d}`;
}

/**
 * T-014.5: the ONE deterministic, timezone-aware formatter for a
 * patient-facing appointment time -- never a raw ISO string, never
 * something the model derives itself. A live, verified defect (T-014.4)
 * showed the model treating a UTC instant's raw hour digits as if they
 * were already clinic-local (16:00Z spoken as "4:00 PM" when the real
 * America/Toronto local time is 12:00 PM) -- exactly the kind of
 * arithmetic Intl's timezone-aware formatting exists to make unnecessary.
 * Only ever used for DISPLAY; the real source of truth stays the ISO
 * `startsAt`/`endsAt` string everywhere else (RPCs, the database, slot
 * matching) -- this never rounds, shifts, or reinterprets that value.
 */
export type SlotDisplay = { displayDate: string; displayTime: string; timezone: string };

export function formatSlotDisplay(instant: string, timeZone: string): SlotDisplay {
  const date = new Date(instant);
  const displayDate = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric" }).format(date);
  const displayTime = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).format(date);
  return { displayDate, displayTime, timezone: timeZone };
}

/** Minutes since local midnight, in the given timezone. */
export function localMinutesOfDay(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(instant);
  const hourStr = parts.find((p) => p.type === "hour")!.value;
  const hour = Number(hourStr) % 24; // "24" at local midnight in some locales
  const minute = Number(parts.find((p) => p.type === "minute")!.value);
  return hour * 60 + minute;
}

function dateKeyPlusDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

function dateKeyToUtcMidnight(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function weekdayIndexOfDateKey(dateKey: string): number {
  return dateKeyToUtcMidnight(dateKey).getUTCDay();
}

export type SearchWindow = { dateFrom: Date; dateTo: Date; targetDateKey: string | null };

/**
 * Resolves a structural date request into a search window for
 * computeAvailableSlots. The window is deliberately generous (a full day
 * of margin on each side) -- exact-day precision is enforced afterward by
 * filterSlotsByPreference against the REAL returned slots, not by this
 * window being pixel-perfect. Falls back to a 14-day open window (matching
 * the widget's own default lookahead) when no date preference is given at
 * all, e.g. "anyone available is fine" with no day mentioned.
 */
export function resolveSearchWindow(
  now: Date,
  timeZone: string,
  params: { relativeDate?: RelativeDate; dayOfWeek?: DayOfWeek; weekOffset?: 0 | 1 },
): SearchWindow {
  const todayKey = localDateKey(now, timeZone);

  if (params.relativeDate === "today") {
    return { dateFrom: now, dateTo: dateKeyToUtcMidnight(dateKeyPlusDays(todayKey, 2)), targetDateKey: todayKey };
  }
  if (params.relativeDate === "tomorrow") {
    const key = dateKeyPlusDays(todayKey, 1);
    return { dateFrom: dateKeyToUtcMidnight(dateKeyPlusDays(key, -1)), dateTo: dateKeyToUtcMidnight(dateKeyPlusDays(key, 2)), targetDateKey: key };
  }
  if (params.relativeDate === "this_weekend" || params.relativeDate === "next_weekend") {
    const todayWeekday = weekdayIndexOfDateKey(todayKey);
    let daysUntilSaturday = (6 - todayWeekday + 7) % 7;
    if (params.relativeDate === "next_weekend") daysUntilSaturday += 7;
    const saturdayKey = dateKeyPlusDays(todayKey, daysUntilSaturday);
    return {
      dateFrom: dateKeyToUtcMidnight(saturdayKey),
      dateTo: dateKeyToUtcMidnight(dateKeyPlusDays(saturdayKey, 3)),
      targetDateKey: null, // spans two real days (Sat+Sun) -- filtered by range, not a single target key
    };
  }
  if (params.dayOfWeek) {
    const todayWeekday = weekdayIndexOfDateKey(todayKey);
    const targetWeekday = DAY_NAMES.indexOf(params.dayOfWeek);
    let daysUntil = (targetWeekday - todayWeekday + 7) % 7;
    if (daysUntil === 0) daysUntil = 7; // "today" is this weekday -- treat as next week's occurrence, not today
    if (params.weekOffset === 1) daysUntil += 7;
    const key = dateKeyPlusDays(todayKey, daysUntil);
    return { dateFrom: dateKeyToUtcMidnight(dateKeyPlusDays(key, -1)), dateTo: dateKeyToUtcMidnight(dateKeyPlusDays(key, 2)), targetDateKey: key };
  }

  // No date preference at all -- the same 14-day default lookahead the
  // structured widget's own default view uses.
  return { dateFrom: now, dateTo: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000), targetDateKey: null };
}

/**
 * Narrows an already-real, already-computed slot list to the patient's
 * stated day/time preference. Pure filtering over trusted data -- never
 * invents or widens what's actually available.
 */
export function filterSlotsByPreference(
  slots: AvailableSlot[],
  timeZone: string,
  params: { targetDateKey?: string | null; timeOfDay?: TimeOfDay; after?: string; before?: string },
): AvailableSlot[] {
  return slots.filter((slot) => {
    const startsAt = new Date(slot.startsAt);
    if (params.targetDateKey && localDateKey(startsAt, timeZone) !== params.targetDateKey) return false;

    const minutesOfDay = localMinutesOfDay(startsAt, timeZone);
    if (params.timeOfDay) {
      const bounds = TIME_OF_DAY_BOUNDS[params.timeOfDay];
      if (minutesOfDay < bounds.afterMinutes || minutesOfDay >= bounds.beforeMinutes) return false;
    }
    if (params.after) {
      const [h, m] = params.after.split(":").map(Number);
      if (minutesOfDay < h * 60 + m) return false;
    }
    if (params.before) {
      const [h, m] = params.before.split(":").map(Number);
      if (minutesOfDay >= h * 60 + m) return false;
    }
    return true;
  });
}
