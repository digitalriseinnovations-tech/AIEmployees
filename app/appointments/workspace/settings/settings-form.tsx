"use client";

import { useActionState } from "react";
import { updateBusinessSettingsAction } from "@/lib/appointments/actions/business-settings";
import type { BusinessSettingsActionResult } from "@/lib/appointments/actions/business-settings-internal";

const initialState: BusinessSettingsActionResult | null = null;

const FIELD_ERROR_FALLBACK: Record<string, string> = {
  invalid_input: "Check the highlighted fields.",
  not_permitted: "Only an owner or admin can change business settings.",
  server_error: "Something went wrong. Please try again.",
};

export function BusinessSettingsForm({
  businessName,
  timezone,
  timeZones,
  canEdit,
}: {
  businessName: string;
  timezone: string;
  timeZones: string[];
  canEdit: boolean;
}) {
  const [state, formAction, isPending] = useActionState(updateBusinessSettingsAction, initialState);

  if (!canEdit) {
    return (
      <dl className="flex flex-col gap-2 text-sm">
        <div>
          <dt className="font-medium">Business name</dt>
          <dd>{businessName}</dd>
        </div>
        <div>
          <dt className="font-medium">Timezone</dt>
          <dd>{timezone}</dd>
        </div>
        <p className="text-xs text-zinc-500">Only an owner or admin can edit this.</p>
      </dl>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        Business name
        <input
          type="text"
          name="name"
          required
          defaultValue={businessName}
          className="rounded border px-3 py-2"
        />
        {state?.ok === false && state.fieldErrors?.name && (
          <span className="text-red-600">{state.fieldErrors.name}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Business timezone
        <select name="timezone" required defaultValue={timezone} className="rounded border px-3 py-2">
          {timeZones.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </select>
        {state?.ok === false && state.fieldErrors?.timezone && (
          <span className="text-red-600">{state.fieldErrors.timezone}</span>
        )}
        <span className="text-xs text-zinc-500">
          Used for notification emails, the AI receptionist, and every appointment time shown to you
          and your patients. This is separate from your location&apos;s timezone, which controls when
          your weekly availability actually opens and closes -- keep the two in sync.
        </span>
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
        className="self-start rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {isPending ? "Saving..." : "Save settings"}
      </button>
    </form>
  );
}
