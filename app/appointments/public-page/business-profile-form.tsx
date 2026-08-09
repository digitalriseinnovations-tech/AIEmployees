"use client";

import { useActionState } from "react";
import { upsertBusinessProfileAction } from "@/lib/appointments/actions/business-profile";
import type { BusinessProfileActionResult } from "@/lib/appointments/actions/business-profile-internal";

const initialState: BusinessProfileActionResult | null = null;

const FIELD_ERROR_FALLBACK: Record<string, string> = {
  invalid_input: "Check the highlighted fields.",
  not_permitted: "Only an owner or admin can change this.",
  server_error: "Something went wrong. Please try again.",
};

export function BusinessProfileForm({
  existingDescription,
  existingLogoUrl,
  canEdit,
}: {
  existingDescription: string | null;
  existingLogoUrl: string | null;
  canEdit: boolean;
}) {
  const [state, formAction, isPending] = useActionState(upsertBusinessProfileAction, initialState);

  if (!canEdit) {
    return (
      <dl className="flex flex-col gap-2 text-sm">
        <div>
          <dt className="font-medium">Description</dt>
          <dd>{existingDescription ?? "Not yet configured"}</dd>
        </div>
        <div>
          <dt className="font-medium">Logo URL</dt>
          <dd>{existingLogoUrl ?? "Not yet configured"}</dd>
        </div>
        <p className="text-xs text-zinc-500">Only an owner or admin can edit this.</p>
      </dl>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        Description (optional)
        <textarea
          name="description"
          rows={3}
          maxLength={500}
          defaultValue={existingDescription ?? ""}
          className="rounded border px-3 py-2"
          placeholder="A short introduction patients see on your public booking page."
        />
        {state?.ok === false && state.fieldErrors?.description && (
          <span className="text-red-600">{state.fieldErrors.description}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Logo URL (optional)
        <input
          type="url"
          name="logoUrl"
          defaultValue={existingLogoUrl ?? ""}
          className="rounded border px-3 py-2"
          placeholder="https://…"
        />
        {state?.ok === false && state.fieldErrors?.logoUrl && (
          <span className="text-red-600">{state.fieldErrors.logoUrl}</span>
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
        {isPending ? "Saving..." : "Save"}
      </button>
    </form>
  );
}
