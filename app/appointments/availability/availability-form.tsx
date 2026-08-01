"use client";

import { useActionState } from "react";
import { addAvailabilityRuleAction } from "@/lib/appointments/actions/availability";
import type { AvailabilityActionResult } from "@/lib/appointments/actions/availability-internal";
import { DAY_LABELS } from "@/lib/appointments/day-labels";

const initialState: AvailabilityActionResult | null = null;

const FIELD_ERROR_FALLBACK: Record<string, string> = {
  invalid_input: "Check the highlighted fields.",
  not_permitted: "Only an owner or admin can change availability.",
  unknown_resource: "Select a valid resource.",
  overlapping_range: "This time range overlaps an existing range for this day.",
  duplicate_range: "This exact time range already exists for this day.",
  server_error: "Something went wrong. Please try again.",
};

export function AvailabilityForm({ resourceId }: { resourceId: string }) {
  const [state, formAction, isPending] = useActionState(addAvailabilityRuleAction, initialState);

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3 rounded border p-4">
      <input type="hidden" name="resourceId" value={resourceId} />
      <label className="flex flex-col gap-1 text-sm">
        Day
        <select name="dayOfWeek" required defaultValue="1" className="rounded border px-2 py-1.5">
          {DAY_LABELS.map((label, index) => (
            <option key={label} value={index}>
              {label}
            </option>
          ))}
        </select>
        {state?.ok === false && state.fieldErrors?.dayOfWeek && (
          <span className="text-red-600">{state.fieldErrors.dayOfWeek}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Start time
        <input type="time" name="startTime" required defaultValue="09:00" className="rounded border px-2 py-1.5" />
        {state?.ok === false && state.fieldErrors?.startTime && (
          <span className="text-red-600">{state.fieldErrors.startTime}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        End time
        <input type="time" name="endTime" required defaultValue="17:00" className="rounded border px-2 py-1.5" />
        {state?.ok === false && state.fieldErrors?.endTime && (
          <span className="text-red-600">{state.fieldErrors.endTime}</span>
        )}
      </label>
      <button
        type="submit"
        disabled={isPending}
        className="rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {isPending ? "Adding..." : "Add range"}
      </button>
      {state?.ok === false && (
        <p role="alert" className="w-full text-sm text-red-600">
          {FIELD_ERROR_FALLBACK[state.reason]}
        </p>
      )}
    </form>
  );
}
