"use client";

import { useActionState } from "react";
import { updateBusinessSettingsAction } from "@/lib/appointments/actions/business-settings";
import type { BusinessSettingsActionResult } from "@/lib/appointments/actions/business-settings-internal";
import { TextField, SelectField, Button, FormError, FormSuccess } from "../../_components/ui";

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
      <dl className="flex flex-col gap-3 text-sm">
        <div>
          <dt className="font-medium text-zinc-700">Business name</dt>
          <dd className="mt-0.5 text-zinc-600">{businessName}</dd>
        </div>
        <div>
          <dt className="font-medium text-zinc-700">Timezone</dt>
          <dd className="mt-0.5 text-zinc-600">{timezone}</dd>
        </div>
        <p className="text-xs text-zinc-500">Only an owner or admin can edit this.</p>
      </dl>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <TextField
        label="Business name"
        name="name"
        required
        defaultValue={businessName}
        error={state?.ok === false ? state.fieldErrors?.name : undefined}
      />
      <SelectField
        label="Business timezone"
        name="timezone"
        required
        defaultValue={timezone}
        error={state?.ok === false ? state.fieldErrors?.timezone : undefined}
        helperText="Used for notification emails, the AI receptionist, and every appointment time shown to you and your patients. This is separate from your location's timezone, which controls when your weekly availability actually opens and closes — keep the two in sync."
      >
        {timeZones.map((tz) => (
          <option key={tz} value={tz}>
            {tz}
          </option>
        ))}
      </SelectField>

      {state?.ok === false && <FormError>{FIELD_ERROR_FALLBACK[state.reason]}</FormError>}
      {state?.ok === true && <FormSuccess>Saved.</FormSuccess>}

      <Button type="submit" variant="primary" loading={isPending} loadingText="Saving…" className="self-start">
        Save settings
      </Button>
    </form>
  );
}
