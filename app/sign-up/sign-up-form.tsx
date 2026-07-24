"use client";

import { useActionState } from "react";
import Link from "next/link";
import { signUpAction, type SignUpActionResult } from "@/lib/auth/actions";

const initialState: SignUpActionResult | null = null;

export function SignUpForm() {
  const [state, formAction, isPending] = useActionState(
    signUpAction,
    initialState,
  );

  if (state?.ok && state.status === "confirmation_required") {
    return (
      <div className="mx-auto flex max-w-sm flex-col gap-4 p-8">
        <h1 className="text-xl font-semibold">Check your email</h1>
        <p className="text-sm text-zinc-600">
          We sent a confirmation link to the email address you entered.
          Follow the link to finish creating your account, then come back
          and sign in.
        </p>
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
