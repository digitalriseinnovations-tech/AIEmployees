"use client";

import { useState, useActionState } from "react";
import { resetPasswordAction, type ResetPasswordActionResult } from "@/lib/auth/actions";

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
    <form action={formAction} className="mx-auto flex max-w-sm flex-col gap-4 p-8">
      <h1 className="text-xl font-semibold">Set a new password</h1>
      <label className="flex flex-col gap-1 text-sm">
        New password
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
        Confirm new password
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
            ? "Passwords must match and be at least 8 characters."
            : "Unable to update your password. The link may have expired -- request a new one."}
        </p>
      )}
      <button
        type="submit"
        disabled={isPending || !password || !confirmPassword || passwordsMismatch}
        className="rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {isPending ? "Updating..." : "Update password"}
      </button>
    </form>
  );
}
