"use client";

import { useState, useActionState } from "react";
import Link from "next/link";
import {
  signUpAction,
  resendVerificationAction,
  type SignUpActionResult,
  type ResendVerificationActionResult,
} from "@/lib/auth/actions";
import { AuthLayout, TextField, PasswordField, Button, FormError, FormSuccess } from "@/app/appointments/_components/ui";

const initialSignUpState: SignUpActionResult | null = null;
const initialResendState: ResendVerificationActionResult | null = null;

function ResendVerification({ email }: { email: string }) {
  const [state, formAction, isPending] = useActionState(
    resendVerificationAction,
    initialResendState,
  );

  if (state?.ok) {
    return <FormSuccess>Sent again — check your inbox (and spam folder).</FormSuccess>;
  }

  return (
    <form action={formAction}>
      <input type="hidden" name="email" value={email} />
      <Button type="submit" variant="secondary" loading={isPending} loadingText="Resending…" className="w-full">
        Resend verification email
      </Button>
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
      <AuthLayout title="Check your email" subtitle="One more step before your clinic is ready.">
        <div className="flex flex-col gap-5">
          <p className="text-sm text-zinc-600">
            If <span className="font-medium text-zinc-900">{email || "that address"}</span> is a new account, we&apos;ve
            sent a verification email — follow the link to finish setting up your clinic. If you already have an
            account, no new email was sent; sign in below or reset your password instead.
          </p>
          <div className="flex flex-col gap-3">
            <ResendVerification email={email} />
            <Link href="/sign-in" className="text-center text-sm font-medium text-indigo-600 hover:text-indigo-700">
              Sign in
            </Link>
            <Link href="/forgot-password" className="text-center text-sm font-medium text-zinc-500 hover:text-zinc-800">
              Forgot password?
            </Link>
          </div>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Your AI receptionist for every appointment"
      subtitle="Answer patient enquiries and book real appointments — even when your team is busy."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/sign-in" className="font-medium text-indigo-600 hover:text-indigo-700">
            Sign in
          </Link>
        </>
      }
    >
      <form action={formAction} className="flex flex-col gap-5">
        <TextField
          label="Email"
          type="email"
          name="email"
          required
          autoComplete="email"
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <PasswordField
          label="Password"
          name="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          helperText="At least 8 characters."
        />
        <PasswordField
          label="Confirm password"
          name="confirmPassword"
          required
          minLength={8}
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          error={passwordsMismatch ? "Passwords do not match." : undefined}
        />

        {state?.ok === false && (
          <FormError>
            {state.reason === "invalid_input"
              ? "Enter a valid email and matching passwords of at least 8 characters."
              : "Unable to create your account. Please try again."}
          </FormError>
        )}

        <Button
          type="submit"
          variant="primary"
          loading={isPending}
          loadingText="Creating account…"
          disabled={!password || !confirmPassword || passwordsMismatch}
          className="w-full"
        >
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
