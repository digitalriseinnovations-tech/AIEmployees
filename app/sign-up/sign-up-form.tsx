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
        {isPending ? "Resending..." : "Didn't get it? Resend the confirmation email"}
      </button>
    </form>
  );
}

export function SignUpForm() {
  const [email, setEmail] = useState("");
  const [state, formAction, isPending] = useActionState(
    signUpAction,
    initialSignUpState,
  );

  if (state?.ok && state.status === "confirmation_required") {
    return (
      <div className="mx-auto flex max-w-sm flex-col gap-4 p-8">
        <h1 className="text-xl font-semibold">Check your email</h1>
        <p className="text-sm text-zinc-600">
          We sent a confirmation link to {email || "the email address you entered"}.
          Follow the link to finish creating your account, then come back
          and sign in.
        </p>
        <ResendVerification email={email} />
        <Link href="/sign-in" className="text-sm underline">
          Go to sign in
        </Link>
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
          className="rounded border px-3 py-2"
        />
      </label>
      {state?.ok === false && (
        <p role="alert" className="text-sm text-red-600">
          {state.reason === "invalid_input"
            ? "Enter a valid email and a password of at least 8 characters."
            : "Unable to create your account. Please try again."}
        </p>
      )}
      <button
        type="submit"
        disabled={isPending}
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
