"use client";

import { useActionState } from "react";
import { upsertLocationAction } from "@/lib/appointments/actions/location";
import type { LocationActionResult } from "@/lib/appointments/actions/location-internal";

const initialState: LocationActionResult | null = null;

const FIELD_ERROR_FALLBACK: Record<string, string> = {
  invalid_input: "Check the highlighted fields.",
  not_permitted: "Only an owner or admin can change the location.",
  server_error: "Something went wrong. Please try again.",
};

export function LocationForm({
  existingLocation,
  timeZones,
  canEdit,
}: {
  existingLocation: { id: string; name: string; timezone: string; address: string | null; phone: string | null } | null;
  timeZones: string[];
  canEdit: boolean;
}) {
  const [state, formAction, isPending] = useActionState(upsertLocationAction, initialState);

  if (!canEdit) {
    return (
      <dl className="flex flex-col gap-2 text-sm">
        <div>
          <dt className="font-medium">Name</dt>
          <dd>{existingLocation?.name ?? "Not yet configured"}</dd>
        </div>
        <div>
          <dt className="font-medium">Timezone</dt>
          <dd>{existingLocation?.timezone ?? "Not yet configured"}</dd>
        </div>
        <div>
          <dt className="font-medium">Phone</dt>
          <dd>{existingLocation?.phone ?? "Not configured"}</dd>
        </div>
        <p className="text-xs text-zinc-500">Only an owner or admin can edit this.</p>
      </dl>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {existingLocation && <input type="hidden" name="locationId" value={existingLocation.id} />}
      <label className="flex flex-col gap-1 text-sm">
        Location name
        <input
          type="text"
          name="name"
          required
          defaultValue={existingLocation?.name ?? ""}
          className="rounded border px-3 py-2"
        />
        {state?.ok === false && state.fieldErrors?.name && (
          <span className="text-red-600">{state.fieldErrors.name}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Timezone
        <select
          name="timezone"
          required
          defaultValue={existingLocation?.timezone ?? ""}
          className="rounded border px-3 py-2"
        >
          <option value="" disabled>
            Select the clinic&apos;s timezone
          </option>
          {timeZones.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </select>
        {state?.ok === false && state.fieldErrors?.timezone && (
          <span className="text-red-600">{state.fieldErrors.timezone}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Address (optional)
        <input
          type="text"
          name="address"
          defaultValue={existingLocation?.address ?? ""}
          className="rounded border px-3 py-2"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Phone (optional)
        <input
          type="tel"
          name="phone"
          defaultValue={existingLocation?.phone ?? ""}
          className="rounded border px-3 py-2"
        />
        <span className="text-xs text-zinc-500">Shown on your public booking page.</span>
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
        {isPending ? "Saving..." : "Save location"}
      </button>
    </form>
  );
}
