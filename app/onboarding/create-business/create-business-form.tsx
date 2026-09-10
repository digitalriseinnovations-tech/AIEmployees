"use client";

import { useActionState, useState } from "react";
import {
  createBusinessAction,
  type CreateBusinessActionResult,
} from "@/lib/onboarding/actions";
import { AuthLayout, TextField, Button, FormError } from "@/app/appointments/_components/ui";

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
    <AuthLayout title="Let's set up your clinic" subtitle="This becomes your workspace, and you'll be its owner.">
      <form action={formAction} className="flex flex-col gap-5">
        <input type="hidden" name="timezone" value={timezone} />
        <TextField
          label="Clinic or business name"
          name="name"
          required
          autoFocus
          placeholder="e.g. Riverside Dental"
          error={state?.ok === false && state.reason === "invalid_input" ? "Enter a business name." : undefined}
        />

        {state?.ok === false && state.reason !== "invalid_input" && (
          <FormError>Something went wrong. Please try again.</FormError>
        )}

        <Button type="submit" variant="primary" loading={isPending} loadingText="Creating…" className="w-full">
          Create business
        </Button>
      </form>
    </AuthLayout>
  );
}
