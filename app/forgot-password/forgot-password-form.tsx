"use client";

import { useActionState } from "react";
import Link from "next/link";
import { forgotPasswordAction, type ForgotPasswordActionResult } from "@/lib/auth/actions";
import { AuthLayout, TextField, Button, FormError } from "@/app/appointments/_components/ui";

const initialState: ForgotPasswordActionResult | null = null;

export function ForgotPasswordForm() {
  const [state, formAction, isPending] = useActionState(
    forgotPasswordAction,
    initialState,
  );

  if (state?.ok) {
    return (
      <AuthLayout title="Check your email" subtitle="If an account exists for that address, a reset link is on its way.">
        <Link href="/sign-in" className="block text-center text-sm font-medium text-indigo-600 hover:text-indigo-700">
          Back to sign in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Reset your password" subtitle="Enter your email and we'll send you a link to reset it.">
      <form action={formAction} className="flex flex-col gap-5">
        <TextField label="Email" type="email" name="email" required autoComplete="email" autoFocus />

        {state?.ok === false && <FormError>Enter a valid email address.</FormError>}

        <div className="flex flex-col gap-3">
          <Button type="submit" variant="primary" loading={isPending} loadingText="Sending…" className="w-full">
            Send reset link
          </Button>
          <Link href="/sign-in" className="text-center text-sm font-medium text-zinc-500 hover:text-zinc-800">
            Back to sign in
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
