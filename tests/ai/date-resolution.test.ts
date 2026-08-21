import { describe, expect, it } from "vitest";
import { resolveSearchWindow, filterSlotsByPreference, localDateKey, localMinutesOfDay } from "@/lib/appointments/ai-conversation/date-resolution";
import type { AvailableSlot } from "@/lib/appointments/availability";

const TZ = "America/New_York";

describe("localDateKey / localMinutesOfDay", () => {
  it("resolves a UTC instant to the correct calendar date and time-of-day in a given timezone", () => {
    // 2026-08-12T15:30:00Z is 11:30 AM in America/New_York (UTC-4, daylight time).
    const instant = new Date("2026-08-12T15:30:00Z");
    expect(localDateKey(instant, TZ)).toBe("2026-08-12");
    expect(localMinutesOfDay(instant, TZ)).toBe(11 * 60 + 30);
  });

  it("crosses a calendar-day boundary correctly near local midnight", () => {
    // 2026-08-13T02:00:00Z is 10:00 PM the PREVIOUS day in America/New_York.
    const instant = new Date("2026-08-13T02:00:00Z");
    expect(localDateKey(instant, TZ)).toBe("2026-08-12");
  });
});

describe("resolveSearchWindow", () => {
  const now = new Date("2026-08-12T15:00:00Z"); // a Wednesday

  it("resolves dayOfWeek to the NEXT occurrence, never today, even if today is that weekday", () => {
    const window = resolveSearchWindow(now, "UTC", { dayOfWeek: "wednesday" });
    // Today (2026-08-12) is a Wednesday -- must resolve to next Wednesday (2026-08-19), not today.
    expect(window.targetDateKey).toBe("2026-08-19");
  });

  it("resolves a future weekday to its next real occurrence", () => {
    const window = resolveSearchWindow(now, "UTC", { dayOfWeek: "friday" });
    expect(window.targetDateKey).toBe("2026-08-14");
  });

  it("weekOffset=1 pushes the resolved date a further week out", () => {
    const window = resolveSearchWindow(now, "UTC", { dayOfWeek: "friday", weekOffset: 1 });
    expect(window.targetDateKey).toBe("2026-08-21");
  });

  it("resolves 'tomorrow' and 'today' relative to the given timezone's current date", () => {
    expect(resolveSearchWindow(now, "UTC", { relativeDate: "tomorrow" }).targetDateKey).toBe("2026-08-13");
    expect(resolveSearchWindow(now, "UTC", { relativeDate: "today" }).targetDateKey).toBe("2026-08-12");
  });

  it("resolves 'this_weekend' to a Saturday-Sunday window without a single target date key", () => {
    const window = resolveSearchWindow(now, "UTC", { relativeDate: "this_weekend" });
    expect(window.targetDateKey).toBeNull();
    expect(localDateKey(window.dateFrom, "UTC")).toBe("2026-08-15"); // Saturday
  });

  it("falls back to a broad 14-day window when no date preference is given at all", () => {
    const window = resolveSearchWindow(now, "UTC", {});
    expect(window.targetDateKey).toBeNull();
    expect(window.dateTo.getTime() - window.dateFrom.getTime()).toBeGreaterThan(13 * 24 * 60 * 60 * 1000);
  });
});

describe("filterSlotsByPreference", () => {
  const slots: AvailableSlot[] = [
    { resourceId: "r1", startsAt: "2026-08-12T13:00:00Z", endsAt: "2026-08-12T13:30:00Z" }, // 9am ET
    { resourceId: "r1", startsAt: "2026-08-12T18:00:00Z", endsAt: "2026-08-12T18:30:00Z" }, // 2pm ET
    { resourceId: "r1", startsAt: "2026-08-12T22:00:00Z", endsAt: "2026-08-12T22:30:00Z" }, // 6pm ET
    { resourceId: "r1", startsAt: "2026-08-13T18:00:00Z", endsAt: "2026-08-13T18:30:00Z" }, // next day
  ];

  it("filters to only the target calendar date, in the given timezone", () => {
    const filtered = filterSlotsByPreference(slots, TZ, { targetDateKey: "2026-08-12" });
    expect(filtered).toHaveLength(3);
  });

  it("filters by timeOfDay bucket", () => {
    const afternoon = filterSlotsByPreference(slots, TZ, { targetDateKey: "2026-08-12", timeOfDay: "afternoon" });
    expect(afternoon).toHaveLength(1);
    expect(afternoon[0].startsAt).toBe("2026-08-12T18:00:00Z");
  });

  it("filters by an explicit 'after' time, e.g. patient said 'after 4'", () => {
    const afterFour = filterSlotsByPreference(slots, TZ, { targetDateKey: "2026-08-12", after: "16:00" });
    expect(afterFour).toHaveLength(1);
    expect(afterFour[0].startsAt).toBe("2026-08-12T22:00:00Z");
  });

  it("never widens the result -- an empty real slot list stays empty regardless of preference", () => {
    expect(filterSlotsByPreference([], TZ, { timeOfDay: "morning" })).toEqual([]);
  });
});
