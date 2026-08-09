import { describe, expect, it } from "vitest";
import {
  parseAnchorDate,
  toDateParam,
  resolveCalendarRange,
  stepAnchor,
  monthGridDays,
  isSameUtcDay,
} from "@/lib/appointments/workspace/calendar-range";

const NOW = new Date("2026-08-05T15:30:00.000Z"); // Wednesday

describe("parseAnchorDate", () => {
  it("parses a YYYY-MM-DD param as UTC midnight", () => {
    expect(parseAnchorDate("2026-08-20", NOW).toISOString()).toBe("2026-08-20T00:00:00.000Z");
  });

  it("falls back to today when the param is missing", () => {
    expect(parseAnchorDate(undefined, NOW).toISOString()).toBe("2026-08-05T00:00:00.000Z");
  });

  it("falls back to today when the param is unparseable", () => {
    expect(parseAnchorDate("not-a-date", NOW).toISOString()).toBe("2026-08-05T00:00:00.000Z");
  });
});

describe("toDateParam", () => {
  it("round-trips through parseAnchorDate", () => {
    const anchor = parseAnchorDate("2026-08-20", NOW);
    expect(toDateParam(anchor)).toBe("2026-08-20");
  });
});

describe("resolveCalendarRange", () => {
  const anchor = parseAnchorDate("2026-08-05", NOW); // Wednesday

  it("day: the single day", () => {
    const { from, to } = resolveCalendarRange("day", anchor);
    expect(from.toISOString()).toBe("2026-08-05T00:00:00.000Z");
    expect(to.toISOString()).toBe("2026-08-06T00:00:00.000Z");
  });

  it("week: Monday-start ISO week containing the anchor", () => {
    const { from, to } = resolveCalendarRange("week", anchor);
    expect(from.toISOString()).toBe("2026-08-03T00:00:00.000Z");
    expect(to.toISOString()).toBe("2026-08-10T00:00:00.000Z");
  });

  it("month: calendar month containing the anchor", () => {
    const { from, to } = resolveCalendarRange("month", anchor);
    expect(from.toISOString()).toBe("2026-08-01T00:00:00.000Z");
    expect(to.toISOString()).toBe("2026-09-01T00:00:00.000Z");
  });

  it("agenda: 14-day rolling window starting at the anchor", () => {
    const { from, to } = resolveCalendarRange("agenda", anchor);
    expect(from.toISOString()).toBe("2026-08-05T00:00:00.000Z");
    expect(to.toISOString()).toBe("2026-08-19T00:00:00.000Z");
  });
});

describe("stepAnchor", () => {
  const anchor = parseAnchorDate("2026-08-05", NOW);

  it("day: steps by one day", () => {
    expect(toDateParam(stepAnchor("day", anchor, 1))).toBe("2026-08-06");
    expect(toDateParam(stepAnchor("day", anchor, -1))).toBe("2026-08-04");
  });

  it("week: steps by seven days", () => {
    expect(toDateParam(stepAnchor("week", anchor, 1))).toBe("2026-08-12");
    expect(toDateParam(stepAnchor("week", anchor, -1))).toBe("2026-07-29");
  });

  it("month: steps to the 1st of the neighbouring month", () => {
    expect(toDateParam(stepAnchor("month", anchor, 1))).toBe("2026-09-01");
    expect(toDateParam(stepAnchor("month", anchor, -1))).toBe("2026-07-01");
  });

  it("agenda: steps by fourteen days", () => {
    expect(toDateParam(stepAnchor("agenda", anchor, 1))).toBe("2026-08-19");
  });
});

describe("monthGridDays", () => {
  it("returns a 42-day grid starting on the Monday on/before the 1st", () => {
    const anchor = parseAnchorDate("2026-08-05", NOW); // August 2026 starts on a Saturday
    const grid = monthGridDays(anchor);
    expect(grid).toHaveLength(42);
    expect(toDateParam(grid[0])).toBe("2026-07-27"); // Monday before Aug 1
    expect(grid[0].getUTCDay()).toBe(1);
  });
});

describe("isSameUtcDay", () => {
  it("true for two instants on the same UTC calendar day", () => {
    expect(isSameUtcDay(new Date("2026-08-05T00:00:00Z"), new Date("2026-08-05T23:59:59Z"))).toBe(true);
  });

  it("false across a UTC day boundary", () => {
    expect(isSameUtcDay(new Date("2026-08-05T23:59:59Z"), new Date("2026-08-06T00:00:00Z"))).toBe(false);
  });
});
