import { describe, it, expect } from "vitest";
import { signUpAction, resetPasswordAction } from "@/lib/auth/actions";

/**
 * Server-side password-match validation (T-012.2, Phase 3A). Both actions
 * return before ever calling headers()/cookies() when validation fails, so
 * these are directly callable outside a real Next.js request -- unlike the
 * success paths (which do reach headers()/cookies() and therefore need a
 * real request context; that boundary is covered instead by
 * tests/auth/confirm-route.test.ts, which proves the real session
 * establishment + updateUser round trip end-to-end).
 */
describe("signUpAction password confirmation", () => {
  it("blocks mismatched passwords before ever calling Supabase", async () => {
    const formData = new FormData();
    formData.set("email", "someone@example.test");
    formData.set("password", "matching1234");
    formData.set("confirmPassword", "different1234");

    const result = await signUpAction(null, formData);
    expect(result).toEqual({ ok: false, reason: "invalid_input" });
  });

  it("blocks an empty confirmation field", async () => {
    const formData = new FormData();
    formData.set("email", "someone@example.test");
    formData.set("password", "matching1234");
    // confirmPassword intentionally not set

    const result = await signUpAction(null, formData);
    expect(result).toEqual({ ok: false, reason: "invalid_input" });
  });

  it("still enforces the existing minimum-length rule even when both passwords match", async () => {
    const formData = new FormData();
    formData.set("email", "someone@example.test");
    formData.set("password", "short");
    formData.set("confirmPassword", "short");

    const result = await signUpAction(null, formData);
    expect(result).toEqual({ ok: false, reason: "invalid_input" });
  });
});

describe("resetPasswordAction password confirmation", () => {
  it("blocks mismatched passwords before ever touching the session", async () => {
    const formData = new FormData();
    formData.set("password", "matching1234");
    formData.set("confirmPassword", "different1234");

    const result = await resetPasswordAction(null, formData);
    expect(result).toEqual({ ok: false, reason: "invalid_input" });
  });

  it("still enforces the existing minimum-length rule even when both passwords match", async () => {
    const formData = new FormData();
    formData.set("password", "short");
    formData.set("confirmPassword", "short");

    const result = await resetPasswordAction(null, formData);
    expect(result).toEqual({ ok: false, reason: "invalid_input" });
  });
});
