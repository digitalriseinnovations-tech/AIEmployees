"use client";

import { useActionState, useState } from "react";
import {
  createBusinessAction,
  type CreateBusinessActionResult,
} from "@/lib/onboarding/actions";

const initialState: CreateBusinessActionResult | null = null;

function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function CreateBusinessForm() {
  const [state, formAction, isPending] = useActionState(
    createBusinessAction,
    initialState,
  );
  const [timezone] = useState(detectTimezone);

  return (
    <form
      action={formAction}
      className="mx-auto flex max-w-sm flex-col gap-4 p-8"
    >
      <h1 className="text-xl font-semibold">Create your business</h1>
      <p className="text-sm text-zinc-600">
        This becomes your workspace, and you&apos;ll be its owner.
      </p>
      <input type="hidden" name="timezone" value={timezone} />
      <label className="flex flex-col gap-1 text-sm">
        Business name
        <input
          type="text"
          name="name"
          required
          autoFocus
          className="rounded border px-3 py-2"
        />
      </label>
      {state?.ok === false && (
        <p role="alert" className="text-sm text-red-600">
          {state.reason === "invalid_input"
            ? "Enter a business name."
            : "Something went wrong. Please try again."}
        </p>
      )}
      <button
        type="submit"
        disabled={isPending}
        className="rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {isPending ? "Creating..." : "Create business"}
      </button>
    </form>
  );
}
