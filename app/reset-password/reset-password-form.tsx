"use client";

import { useState, useActionState } from "react";
import { resetPasswordAction, type ResetPasswordActionResult } from "@/lib/auth/actions";
import { AuthLayout, PasswordField, Button, FormError } from "@/app/appointments/_components/ui";

const initialState: ResetPasswordActionResult | null = null;

export function ResetPasswordForm() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [state, formAction, isPending] = useActionState(
    resetPasswordAction,
    initialState,
  );

  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  return (
    <AuthLayout title="Set a new password" subtitle="Choose a new password for your account.">
      <form action={formAction} className="flex flex-col gap-5">
        <PasswordField
          label="New password"
          name="password"
          required
          minLength={8}
          autoComplete="new-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          helperText="At least 8 characters."
        />
        <PasswordField
          label="Confirm new password"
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
              ? "Passwords must match and be at least 8 characters."
              : "Unable to update your password. The link may have expired — request a new one."}
          </FormError>
        )}

        <Button
          type="submit"
          variant="primary"
          loading={isPending}
          loadingText="Updating…"
          disabled={!password || !confirmPassword || passwordsMismatch}
          className="w-full"
        >
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}
