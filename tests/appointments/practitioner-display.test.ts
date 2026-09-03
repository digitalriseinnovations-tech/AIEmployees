import { describe, expect, it } from "vitest";
import { getPractitionerInitials } from "@/lib/appointments/practitioner-display";

describe("getPractitionerInitials (fallback avatar)", () => {
  it("uses first+last initials for a two-part name", () => {
    expect(getPractitionerInitials("Maya Patel")).toBe("MP");
  });

  it("uses first+last initials for a longer name, ignoring middle parts", () => {
    expect(getPractitionerInitials("Dr. James Robert Wu")).toBe("DW");
  });

  it("uses the first two letters for a single-word name", () => {
    expect(getPractitionerInitials("Cher")).toBe("CH");
  });

  it("handles extra whitespace", () => {
    expect(getPractitionerInitials("  Maya   Patel  ")).toBe("MP");
  });

  it("falls back to a placeholder for an empty name rather than throwing", () => {
    expect(getPractitionerInitials("")).toBe("?");
  });
});
