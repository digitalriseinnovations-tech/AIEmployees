"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit/log";
import { isSafeRedirectPath } from "@/lib/auth/redirect";

export type SignUpActionResult =
  | { ok: true; status: "confirmation_required" }
  | { ok: false; reason: "invalid_input" | "auth_failed" };

/**
 * Handles both possible project configurations without needing to know
 * which one is active: if email confirmation is off, Supabase returns a
 * session immediately and this redirects straight into the app; if it's
 * on, no session comes back and the caller shows a "check your email"
 * state instead. Never shows a raw Supabase error to the user.
 */
export async function signUpAction(
  _prevState: SignUpActionResult | null,
  formData: FormData,
): Promise<SignUpActionResult> {
  const email = formData.get("email");
  const password = formData.get("password");

  if (
    typeof email !== "string" ||
    !email.includes("@") ||
    typeof password !== "string" ||
    password.length < 8
  ) {
    return { ok: false, reason: "invalid_input" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({ email, password });

  if (error || !data.user) {
    return { ok: false, reason: "auth_failed" };
  }

  if (data.session) {
    redirect("/");
  }

  return { ok: true, status: "confirmation_required" };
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
