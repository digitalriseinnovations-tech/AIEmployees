import { describe, expect, it } from "vitest";
import { resolvePeriod } from "@/lib/appointments/workspace/period";

// Pure function, no DB required -- Wednesday 2026-08-05T15:30:00Z as a fixed
// "now" so every preset's boundary is deterministic.
const NOW = new Date("2026-08-05T15:30:00.000Z");

describe("resolvePeriod", () => {
  it("today: UTC midnight to next UTC midnight", () => {
    const period = resolvePeriod("today", undefined, NOW);
    expect(period.from.toISOString()).toBe("2026-08-05T00:00:00.000Z");
    expect(period.to.toISOString()).toBe("2026-08-06T00:00:00.000Z");
  });

  it("yesterday: the day before today", () => {
    const period = resolvePeriod("yesterday", undefined, NOW);
    expect(period.from.toISOString()).toBe("2026-08-04T00:00:00.000Z");
    expect(period.to.toISOString()).toBe("2026-08-05T00:00:00.000Z");
  });

  it("this_week: Monday-start ISO week containing now", () => {
    const period = resolvePeriod("this_week", undefined, NOW);
    expect(period.from.toISOString()).toBe("2026-08-03T00:00:00.000Z"); // Monday
    expect(period.to.toISOString()).toBe("2026-08-10T00:00:00.000Z");
  });

  it("last_week: the ISO week immediately before this_week", () => {
    const period = resolvePeriod("last_week", undefined, NOW);
    expect(period.from.toISOString()).toBe("2026-07-27T00:00:00.000Z");
    expect(period.to.toISOString()).toBe("2026-08-03T00:00:00.000Z");
  });

  it("this_month: calendar month containing now", () => {
    const period = resolvePeriod("this_month", undefined, NOW);
    expect(period.from.toISOString()).toBe("2026-08-01T00:00:00.000Z");
    expect(period.to.toISOString()).toBe("2026-09-01T00:00:00.000Z");
  });

  it("last_month: the calendar month before this_month", () => {
    const period = resolvePeriod("last_month", undefined, NOW);
    expect(period.from.toISOString()).toBe("2026-07-01T00:00:00.000Z");
    expect(period.to.toISOString()).toBe("2026-08-01T00:00:00.000Z");
  });

  it("custom: inclusive start date to exclusive end-of-day after the end date", () => {
    const period = resolvePeriod("custom", { from: "2026-08-01", to: "2026-08-03" }, NOW);
    expect(period.from.toISOString()).toBe("2026-08-01T00:00:00.000Z");
    expect(period.to.toISOString()).toBe("2026-08-04T00:00:00.000Z");
  });

  it("custom: falls back to today when no range is supplied", () => {
    const period = resolvePeriod("custom", undefined, NOW);
    expect(period.label).toBe("Today");
  });

  it("custom: falls back to today when the range is invalid (end before start)", () => {
    const period = resolvePeriod("custom", { from: "2026-08-05", to: "2026-08-01" }, NOW);
    expect(period.label).toBe("Today");
  });

  it("custom: falls back to today when a date string cannot be parsed", () => {
    const period = resolvePeriod("custom", { from: "not-a-date", to: "2026-08-01" }, NOW);
    expect(period.label).toBe("Today");
  });
});
