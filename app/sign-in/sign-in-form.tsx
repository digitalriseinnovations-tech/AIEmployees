"use client";

import { useActionState } from "react";
import Link from "next/link";
import { signInAction, type SignInActionResult } from "@/lib/auth/actions";
import { AuthLayout, TextField, PasswordField, Button, FormError, FormSuccess } from "@/app/appointments/_components/ui";

const initialState: SignInActionResult | null = null;

export function SignInForm({
  redirectTo,
  banner,
}: {
  redirectTo: string;
  banner?: { tone: "error" | "success"; message: string };
}) {
  const [state, formAction, isPending] = useActionState(
    signInAction,
    initialState,
  );

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to your clinic workspace."
      footer={
        <>
          Need an account?{" "}
          <Link href="/sign-up" className="font-medium text-indigo-600 hover:text-indigo-700">
            Sign up
          </Link>
        </>
      }
    >
      <form action={formAction} className="flex flex-col gap-5">
        <input type="hidden" name="redirectTo" value={redirectTo} />

        {banner && (banner.tone === "error" ? <FormError>{banner.message}</FormError> : <FormSuccess>{banner.message}</FormSuccess>)}

        <TextField label="Email" type="email" name="email" required autoComplete="email" autoFocus />
        <PasswordField label="Password" name="password" required autoComplete="current-password" />

        {state?.ok === false && (
          <FormError>
            {state.reason === "invalid_input" ? "Enter your email and password." : "Incorrect email or password."}
          </FormError>
        )}

        <div className="flex flex-col gap-3">
          <Button type="submit" variant="primary" loading={isPending} loadingText="Signing in…" className="w-full">
            Sign in
          </Button>
          <Link href="/forgot-password" className="text-center text-sm font-medium text-zinc-500 hover:text-zinc-800">
            Forgot password?
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
