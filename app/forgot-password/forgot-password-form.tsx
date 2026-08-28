"use client";

import { useActionState } from "react";
import Link from "next/link";
import { forgotPasswordAction, type ForgotPasswordActionResult } from "@/lib/auth/actions";

const initialState: ForgotPasswordActionResult | null = null;

export function ForgotPasswordForm() {
  const [state, formAction, isPending] = useActionState(
    forgotPasswordAction,
    initialState,
  );

  if (state?.ok) {
    return (
      <div className="mx-auto flex max-w-sm flex-col gap-4 p-8">
        <h1 className="text-xl font-semibold">Check your email</h1>
        <p className="text-sm text-zinc-600">
          If an account exists for that email address, we&apos;ve sent a link to reset your password.
        </p>
        <Link href="/sign-in" className="text-sm underline">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="mx-auto flex max-w-sm flex-col gap-4 p-8">
      <h1 className="text-xl font-semibold">Reset your password</h1>
      <p className="text-sm text-zinc-600">Enter your email and we&apos;ll send you a link to reset your password.</p>
      <label className="flex flex-col gap-1 text-sm">
        Email
        <input type="email" name="email" required autoComplete="email" className="rounded border px-3 py-2" />
      </label>
      {state?.ok === false && (
        <p role="alert" className="text-sm text-red-600">
          Enter a valid email address.
        </p>
      )}
      <button
        type="submit"
        disabled={isPending}
        className="rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {isPending ? "Sending..." : "Send reset link"}
      </button>
      <p className="text-sm text-zinc-600">
        <Link href="/sign-in" className="underline">Back to sign in</Link>
      </p>
    </form>
  );
}
