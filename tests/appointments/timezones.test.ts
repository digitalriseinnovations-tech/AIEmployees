import { describe, expect, it } from "vitest";
import {
  isValidIanaTimeZone,
  listIanaTimeZones,
  resolveDisplayTimeZone,
  shouldOfferTimeZoneToggle,
} from "@/lib/appointments/timezones";

describe("isValidIanaTimeZone", () => {
  it("accepts real IANA zones", () => {
    expect(isValidIanaTimeZone("America/Edmonton")).toBe(true);
    expect(isValidIanaTimeZone("America/Toronto")).toBe(true);
    expect(isValidIanaTimeZone("UTC")).toBe(true);
    expect(isValidIanaTimeZone("Asia/Kolkata")).toBe(true);
  });

  it("rejects garbage and empty input rather than silently accepting it", () => {
    expect(isValidIanaTimeZone("Not/ARealZone")).toBe(false);
    expect(isValidIanaTimeZone("")).toBe(false);
    expect(isValidIanaTimeZone("   ")).toBe(false);
  });

  it("listIanaTimeZones includes both zones relevant to the reported bug", () => {
    const zones = listIanaTimeZones();
    expect(zones).toContain("America/Edmonton");
    expect(zones).toContain("America/Toronto");
  });
});

describe("resolveDisplayTimeZone", () => {
  it("uses the business timezone when preference is 'business'", () => {
    expect(resolveDisplayTimeZone("business", "America/Edmonton", "Asia/Kolkata")).toBe("America/Edmonton");
  });

  it("uses the visitor timezone when preference is 'visitor' and it has been detected", () => {
    expect(resolveDisplayTimeZone("visitor", "America/Edmonton", "Asia/Kolkata")).toBe("Asia/Kolkata");
  });

  it("falls back to business timezone when visitor timezone is not yet known (pre-hydration)", () => {
    expect(resolveDisplayTimeZone("visitor", "America/Edmonton", null)).toBe("America/Edmonton");
  });
});

describe("shouldOfferTimeZoneToggle", () => {
  it("offers the toggle when the visitor is in a genuinely different zone", () => {
    expect(shouldOfferTimeZoneToggle("America/Edmonton", "Asia/Kolkata")).toBe(true);
  });

  it("does not offer the toggle before the visitor timezone is detected", () => {
    expect(shouldOfferTimeZoneToggle("America/Edmonton", null)).toBe(false);
  });

  it("does not offer the toggle when both zones are identical -- nothing to switch between", () => {
    expect(shouldOfferTimeZoneToggle("America/Edmonton", "America/Edmonton")).toBe(false);
  });
});

/**
 * The reported bug: a slot stored as an instant (UTC ISO timestamp) was
 * displayed without an explicit timeZone, so it silently rendered in
 * whatever the browser/server's own default zone happened to be (in the
 * field report: a visitor in India viewing a clinic's 9am-5pm Edmonton
 * hours as roughly 6:30pm-2am). These tests exercise the exact
 * `toLocaleTimeString(..., { timeZone })` pattern every fixed component
 * now uses, across a real DST boundary, to prove the fix is genuinely
 * DST-correct and not just "correct on the day someone happened to test
 * it."
 */
describe("explicit-timeZone formatting across DST boundaries (America/Edmonton)", () => {
  function formatTime(iso: string, timeZone: string) {
    return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  }

  it("renders a winter (MST, UTC-7) morning appointment correctly", () => {
    // 2026-01-12 16:00 UTC = 09:00 MST (Edmonton does not observe DST in January).
    expect(formatTime("2026-01-12T16:00:00.000Z", "America/Edmonton")).toBe("9:00 AM");
  });

  it("renders a summer (MDT, UTC-6) morning appointment correctly", () => {
    // 2026-07-13 15:00 UTC = 09:00 MDT.
    expect(formatTime("2026-07-13T15:00:00.000Z", "America/Edmonton")).toBe("9:00 AM");
  });

  it("renders correctly on both sides of the spring-forward transition (2026-03-08, 2am -> 3am MDT)", () => {
    // Before the transition (still MST, UTC-7): 2026-03-07 16:00 UTC = 09:00 MST.
    expect(formatTime("2026-03-07T16:00:00.000Z", "America/Edmonton")).toBe("9:00 AM");
    // After the transition (now MDT, UTC-6): 2026-03-09 15:00 UTC = 09:00 MDT.
    expect(formatTime("2026-03-09T15:00:00.000Z", "America/Edmonton")).toBe("9:00 AM");
  });

  it("renders correctly on both sides of the fall-back transition (2026-11-01, 2am -> 1am MST)", () => {
    // Before the transition (still MDT, UTC-6): 2026-10-31 15:00 UTC = 09:00 MDT.
    expect(formatTime("2026-10-31T15:00:00.000Z", "America/Edmonton")).toBe("9:00 AM");
    // After the transition (now MST, UTC-7): 2026-11-02 16:00 UTC = 09:00 MST.
    expect(formatTime("2026-11-02T16:00:00.000Z", "America/Edmonton")).toBe("9:00 AM");
  });

  it("the same instant renders as a materially different time in the visitor's own zone (Asia/Kolkata, UTC+5:30)", () => {
    // This is the exact symptom from the field report: the same instant
    // shown without an explicit timeZone would pick up whatever zone the
    // rendering environment defaulted to. Explicitly requesting each zone
    // must produce two different, individually-correct wall-clock times.
    const instant = "2026-07-13T15:00:00.000Z"; // 09:00 MDT
    expect(formatTime(instant, "America/Edmonton")).toBe("9:00 AM");
    expect(formatTime(instant, "Asia/Kolkata")).toBe("8:30 PM");
  });

  it("America/Toronto and America/Edmonton disagree on the same instant -- proves the business-vs-location timezone divergence bug is real", () => {
    // The root cause: businesses.timezone (America/Toronto, wrong) and
    // locations.timezone (America/Edmonton, correct) diverging would
    // display two different times for the exact same appointment
    // depending on which column a given surface happened to read.
    const instant = "2026-07-13T15:00:00.000Z";
    expect(formatTime(instant, "America/Edmonton")).toBe("9:00 AM");
    expect(formatTime(instant, "America/Toronto")).toBe("11:00 AM");
  });
});
