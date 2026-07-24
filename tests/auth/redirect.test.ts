import { describe, expect, it } from "vitest";
import { isSafeRedirectPath } from "@/lib/auth/redirect";

describe("isSafeRedirectPath", () => {
  it("accepts a simple relative path", () => {
    expect(isSafeRedirectPath("/onboarding/create-business")).toBe(true);
    expect(isSafeRedirectPath("/")).toBe(true);
  });

  it("rejects protocol-relative URLs", () => {
    expect(isSafeRedirectPath("//evil.com")).toBe(false);
    expect(isSafeRedirectPath("/\\evil.com")).toBe(false);
  });

  it("rejects absolute URLs with a scheme", () => {
    expect(isSafeRedirectPath("https://evil.com")).toBe(false);
    expect(isSafeRedirectPath("http://evil.com/path")).toBe(false);
    expect(isSafeRedirectPath("javascript:alert(1)")).toBe(false);
  });

  it("rejects a scheme smuggled in later in the string", () => {
    expect(isSafeRedirectPath("/redirect?next=https://evil.com")).toBe(false);
  });

  it("rejects non-string or empty input", () => {
    expect(isSafeRedirectPath(undefined)).toBe(false);
    expect(isSafeRedirectPath(null)).toBe(false);
    expect(isSafeRedirectPath("")).toBe(false);
    expect(isSafeRedirectPath(42)).toBe(false);
  });

  it("rejects a path that does not start with a slash", () => {
    expect(isSafeRedirectPath("onboarding/create-business")).toBe(false);
  });
});
