"use client";

import { useActionState } from "react";
import Link from "next/link";
import { signInAction, type SignInActionResult } from "@/lib/auth/actions";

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
    <form
      action={formAction}
      className="mx-auto flex max-w-sm flex-col gap-4 p-8"
    >
      <h1 className="text-xl font-semibold">Sign in</h1>
      <input type="hidden" name="redirectTo" value={redirectTo} />
      {banner && (
        <p className={`text-sm ${banner.tone === "error" ? "text-red-600" : "text-emerald-600"}`}>{banner.message}</p>
      )}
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
          autoComplete="current-password"
          className="rounded border px-3 py-2"
        />
      </label>
      {state?.ok === false && (
        <p role="alert" className="text-sm text-red-600">
          {state.reason === "invalid_input"
            ? "Enter your email and password."
            : "Incorrect email or password."}
        </p>
      )}
      <button
        type="submit"
        disabled={isPending}
        className="rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {isPending ? "Signing in..." : "Sign in"}
      </button>
      <p className="text-sm text-zinc-600">
        <Link href="/forgot-password" className="underline">Forgot password?</Link>
      </p>
      <p className="text-sm text-zinc-600">
        Need an account? <Link href="/sign-up" className="underline">Sign up</Link>
      </p>
    </form>
  );
}
