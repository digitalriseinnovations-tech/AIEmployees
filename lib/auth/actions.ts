"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit/log";
import { isSafeRedirectPath } from "@/lib/auth/redirect";

/** Same derivation as lib/appointments/actions/public-booking.ts's resolveOrigin() -- real request headers, never a hardcoded host, so confirmation/reset links always point at whichever environment actually sent them. */
async function resolveOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export type SignUpActionResult =
  | { ok: true; status: "confirmation_required" }
  | { ok: false; reason: "invalid_input" | "auth_failed" };

/**
 * Handles both possible project configurations without needing to know
 * which one is active: if email confirmation is off, Supabase returns a
 * session immediately and this redirects straight into the app; if it's
 * on, no session comes back and the caller shows a "check your email"
 * state instead. Never shows a raw Supabase error to the user.
 *
 * emailRedirectTo becomes {{ .RedirectTo }} in the Supabase "Confirm
 * signup" email template, which must be configured to link to
 * `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=signup` (app/auth/confirm/route.ts)
 * -- a dashboard-only change, see the T-012.1 report for exact steps.
 */
export async function signUpAction(
  _prevState: SignUpActionResult | null,
  formData: FormData,
): Promise<SignUpActionResult> {
  const email = formData.get("email");
  const password = formData.get("password");
  const confirmPassword = formData.get("confirmPassword");

  if (
    typeof email !== "string" ||
    !email.includes("@") ||
    typeof password !== "string" ||
    password.length < 8 ||
    password !== confirmPassword
  ) {
    return { ok: false, reason: "invalid_input" };
  }

  const origin = await resolveOrigin();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/auth/confirm?next=/` },
  });

  if (error || !data.user) {
    return { ok: false, reason: "auth_failed" };
  }

  if (data.session) {
    redirect("/");
  }

  return { ok: true, status: "confirmation_required" };
}

export type ResendVerificationActionResult =
  | { ok: true }
  | { ok: false; reason: "invalid_input" };

/**
 * Same generic-response posture as forgotPasswordAction, for the same
 * reason: Supabase's resend() already silently no-ops for an
 * already-confirmed account (found live -- see the T-012.1 follow-up
 * report for how this was diagnosed) rather than erroring, so there is no
 * safe way to tell the caller "that worked" vs "there was nothing to
 * resend" without leaking account state. Always shows the same "check
 * your email" outcome either way.
 */
export async function resendVerificationAction(
  _prevState: ResendVerificationActionResult | null,
  formData: FormData,
): Promise<ResendVerificationActionResult> {
  const email = formData.get("email");
  if (typeof email !== "string" || !email.includes("@")) {
    return { ok: false, reason: "invalid_input" };
  }

  const origin = await resolveOrigin();
  const supabase = await createClient();
  await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${origin}/auth/confirm?next=/` },
  });

  return { ok: true };
}

export type ForgotPasswordActionResult =
  | { ok: true }
  | { ok: false; reason: "invalid_input" };

/**
 * Always resolves to the same generic "check your email" outcome whether
 * or not the address has an account -- Supabase's own resetPasswordForEmail
 * already avoids revealing account existence via error, and this preserves
 * that instead of adding a way to distinguish the two cases.
 */
export async function forgotPasswordAction(
  _prevState: ForgotPasswordActionResult | null,
  formData: FormData,
): Promise<ForgotPasswordActionResult> {
  const email = formData.get("email");
  if (typeof email !== "string" || !email.includes("@")) {
    return { ok: false, reason: "invalid_input" };
  }

  const origin = await resolveOrigin();
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/confirm?next=/reset-password`,
  });

  return { ok: true };
}

export type ResetPasswordActionResult =
  | { ok: false; reason: "invalid_input" | "auth_failed" };

/**
 * Requires the active recovery session app/auth/confirm/route.ts already
 * established via cookies (type=recovery) -- there is no separate token
 * handling here. Signs the user out afterward so they sign back in with
 * the new password deliberately, rather than silently keeping the
 * short-lived recovery session as their real session.
 */
export async function resetPasswordAction(
  _prevState: ResetPasswordActionResult | null,
  formData: FormData,
): Promise<ResetPasswordActionResult> {
  const password = formData.get("password");
  const confirmPassword = formData.get("confirmPassword");

  if (
    typeof password !== "string" ||
    password.length < 8 ||
    password !== confirmPassword
  ) {
    return { ok: false, reason: "invalid_input" };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return { ok: false, reason: "auth_failed" };
  }

  await supabase.auth.signOut();
  redirect("/sign-in?reset=success");
}

export type SignInActionResult = {
  ok: false;
  reason: "invalid_input" | "auth_failed";
};

export async function signInAction(
  _prevState: SignInActionResult | null,
  formData: FormData,
): Promise<SignInActionResult> {
  const email = formData.get("email");
  const password = formData.get("password");
  const redirectTo = formData.get("redirectTo");

  if (
    typeof email !== "string" ||
    email.length === 0 ||
    typeof password !== "string" ||
    password.length === 0
  ) {
    return { ok: false, reason: "invalid_input" };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return { ok: false, reason: "auth_failed" };
  }

  const target = isSafeRedirectPath(redirectTo) ? redirectTo : "/";
  redirect(target);
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();

  // Logged BEFORE signing out, while the session (and therefore auth.uid()
  // inside the RPC) is still valid.
  await logAuditEvent("user.signed_out");

  await supabase.auth.signOut();
  redirect("/sign-in");
}
