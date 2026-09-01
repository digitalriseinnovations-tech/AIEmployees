"use client";

import { useState, useActionState } from "react";
import Link from "next/link";
import {
  signUpAction,
  resendVerificationAction,
  type SignUpActionResult,
  type ResendVerificationActionResult,
} from "@/lib/auth/actions";

const initialSignUpState: SignUpActionResult | null = null;
const initialResendState: ResendVerificationActionResult | null = null;

function ResendVerification({ email }: { email: string }) {
  const [state, formAction, isPending] = useActionState(
    resendVerificationAction,
    initialResendState,
  );

  if (state?.ok) {
    return <p className="text-sm text-emerald-600">Sent again -- check your inbox (and spam folder).</p>;
  }

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="email" value={email} />
      <button type="submit" disabled={isPending} className="text-left text-sm underline disabled:opacity-50">
        {isPending ? "Resending..." : "Resend verification email"}
      </button>
    </form>
  );
}

export function SignUpForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [state, formAction, isPending] = useActionState(
    signUpAction,
    initialSignUpState,
  );

  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  if (state?.ok && state.status === "confirmation_required") {
    return (
      <div className="mx-auto flex max-w-sm flex-col gap-4 p-8">
        <h1 className="text-xl font-semibold">Almost there</h1>
        <p className="text-sm text-zinc-600">
          If <span className="font-medium text-zinc-900">{email || "that address"}</span> is a new account, we&apos;ve
          sent a verification email -- follow the link to finish setting up your clinic. If you already have an
          account, no new email was sent; sign in below or reset your password instead.
        </p>
        <div className="flex flex-col gap-2 rounded border border-zinc-200 p-3">
          <Link href="/sign-in" className="text-sm underline">
            Sign in
          </Link>
          <Link href="/forgot-password" className="text-sm underline">
            Forgot password?
          </Link>
          <ResendVerification email={email} />
        </div>
      </div>
    );
  }

  return (
    <form
      action={formAction}
      className="mx-auto flex max-w-sm flex-col gap-4 p-8"
    >
      <h1 className="text-xl font-semibold">Sign up</h1>
      <label className="flex flex-col gap-1 text-sm">
        Email
        <input
          type="email"
          name="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded border px-3 py-2"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Password
        <input
          type="password"
          name="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="rounded border px-3 py-2"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Confirm password
        <input
          type="password"
          name="confirmPassword"
          required
          minLength={8}
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          className="rounded border px-3 py-2"
        />
      </label>
      {passwordsMismatch && (
        <p role="alert" className="text-sm text-red-600">
          Passwords do not match.
        </p>
      )}
      {state?.ok === false && (
        <p role="alert" className="text-sm text-red-600">
          {state.reason === "invalid_input"
            ? "Enter a valid email and matching passwords of at least 8 characters."
            : "Unable to create your account. Please try again."}
        </p>
      )}
      <button
        type="submit"
        disabled={isPending || !password || !confirmPassword || passwordsMismatch}
        className="rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {isPending ? "Creating account..." : "Create account"}
      </button>
      <p className="text-sm text-zinc-600">
        Already have an account? <Link href="/sign-in" className="underline">Sign in</Link>
      </p>
    </form>
  );
}
