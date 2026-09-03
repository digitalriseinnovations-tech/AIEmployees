"use client";

import { useTransition } from "react";
import { setResourceActiveAction } from "@/lib/appointments/actions/resources";

export function ActiveToggle({ resourceId, initiallyActive }: { resourceId: string; initiallyActive: boolean }) {
  const [isPending, startTransition] = useTransition();

  return (
    <label className="flex items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white px-4 py-3">
      <span>
        <span className="block text-sm font-medium text-zinc-900">Active for booking</span>
        <span className="block text-xs text-zinc-500">Inactive practitioners will not appear in the booking flow.</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={initiallyActive}
        disabled={isPending}
        onClick={() =>
          startTransition(async () => {
            await setResourceActiveAction(resourceId, !initiallyActive);
          })
        }
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
          initiallyActive ? "bg-indigo-600" : "bg-zinc-200"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
            initiallyActive ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
    </label>
  );
}
