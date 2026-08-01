"use client";

import { useActionState } from "react";
import { upsertServiceAction } from "@/lib/appointments/actions/services";
import type { ServiceActionResult } from "@/lib/appointments/actions/services-internal";

const initialState: ServiceActionResult | null = null;

const FIELD_ERROR_FALLBACK: Record<string, string> = {
  invalid_input: "Check the highlighted fields.",
  not_permitted: "Only an owner or admin can change services.",
  no_location: "Create the clinic location before adding a service.",
  server_error: "Something went wrong. Please try again.",
};

export function ServiceForm({
  existingService,
}: {
  existingService?: {
    id: string;
    name: string;
    duration_minutes: number;
    buffer_before_minutes: number;
    buffer_after_minutes: number;
  };
}) {
  const [state, formAction, isPending] = useActionState(upsertServiceAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {existingService && <input type="hidden" name="serviceId" value={existingService.id} />}
      <label className="flex flex-col gap-1 text-sm">
        Name
        <input
          type="text"
          name="name"
          required
          defaultValue={existingService?.name ?? ""}
          className="rounded border px-3 py-2"
        />
        {state?.ok === false && state.fieldErrors?.name && (
          <span className="text-red-600">{state.fieldErrors.name}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Duration (minutes)
        <input
          type="number"
          name="durationMinutes"
          min={1}
          required
          defaultValue={existingService?.duration_minutes ?? 30}
          className="rounded border px-3 py-2"
        />
        {state?.ok === false && state.fieldErrors?.durationMinutes && (
          <span className="text-red-600">{state.fieldErrors.durationMinutes}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Buffer before (minutes)
        <input
          type="number"
          name="bufferBeforeMinutes"
          min={0}
          defaultValue={existingService?.buffer_before_minutes ?? 0}
          className="rounded border px-3 py-2"
        />
        {state?.ok === false && state.fieldErrors?.bufferBeforeMinutes && (
          <span className="text-red-600">{state.fieldErrors.bufferBeforeMinutes}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Buffer after (minutes)
        <input
          type="number"
          name="bufferAfterMinutes"
          min={0}
          defaultValue={existingService?.buffer_after_minutes ?? 0}
          className="rounded border px-3 py-2"
        />
        {state?.ok === false && state.fieldErrors?.bufferAfterMinutes && (
          <span className="text-red-600">{state.fieldErrors.bufferAfterMinutes}</span>
        )}
      </label>
      {state?.ok === false && (
        <p role="alert" className="text-sm text-red-600">
          {FIELD_ERROR_FALLBACK[state.reason]}
        </p>
      )}
      {state?.ok === true && <p className="text-sm text-emerald-600">Saved.</p>}
      <button
        type="submit"
        disabled={isPending}
        className="rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {isPending ? "Saving..." : "Save service"}
      </button>
    </form>
  );
}
