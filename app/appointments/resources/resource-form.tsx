"use client";

import { useActionState } from "react";
import { upsertResourceAction } from "@/lib/appointments/actions/resources";
import type { ResourceActionResult } from "@/lib/appointments/actions/resources-internal";

const initialState: ResourceActionResult | null = null;

const FIELD_ERROR_FALLBACK: Record<string, string> = {
  invalid_input: "Check the highlighted fields.",
  not_permitted: "Only an owner or admin can change resources.",
  no_location: "Create the clinic location before adding a resource.",
  server_error: "Something went wrong. Please try again.",
};

export function ResourceForm({
  existingResource,
}: {
  existingResource?: {
    id: string;
    name: string;
    resource_type: string;
    title: string | null;
    specialty: string | null;
    bio: string | null;
    photo_url: string | null;
  };
}) {
  const [state, formAction, isPending] = useActionState(upsertResourceAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {existingResource && <input type="hidden" name="resourceId" value={existingResource.id} />}
      <label className="flex flex-col gap-1 text-sm">
        Name
        <input
          type="text"
          name="name"
          required
          defaultValue={existingResource?.name ?? ""}
          className="rounded border px-3 py-2"
        />
        {!state?.ok && state?.fieldErrors?.name && <span className="text-red-600">{state.fieldErrors.name}</span>}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Type
        <select
          name="resourceType"
          required
          defaultValue={existingResource?.resource_type ?? "person"}
          className="rounded border px-3 py-2"
        >
          <option value="person">Person</option>
          <option value="asset">Asset</option>
        </select>
        {!state?.ok && state?.fieldErrors?.resourceType && (
          <span className="text-red-600">{state.fieldErrors.resourceType}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Professional title <span className="text-zinc-400">(optional)</span>
        <input
          type="text"
          name="title"
          placeholder="e.g. Physiotherapist"
          defaultValue={existingResource?.title ?? ""}
          className="rounded border px-3 py-2"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Specialty <span className="text-zinc-400">(optional)</span>
        <input
          type="text"
          name="specialty"
          placeholder="e.g. Sports injury rehabilitation"
          defaultValue={existingResource?.specialty ?? ""}
          className="rounded border px-3 py-2"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Photo URL <span className="text-zinc-400">(optional)</span>
        <input
          type="url"
          name="photoUrl"
          placeholder="https://..."
          defaultValue={existingResource?.photo_url ?? ""}
          className="rounded border px-3 py-2"
        />
        {!state?.ok && state?.fieldErrors?.photoUrl && (
          <span className="text-red-600">{state.fieldErrors.photoUrl}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Short public introduction <span className="text-zinc-400">(optional)</span>
        <textarea
          name="bio"
          rows={3}
          placeholder="A sentence or two patients will see when booking."
          defaultValue={existingResource?.bio ?? ""}
          className="rounded border px-3 py-2"
        />
      </label>
      {state?.ok === false && (
        <p role="alert" className="text-sm text-red-600">
          {FIELD_ERROR_FALLBACK[state.reason]}
        </p>
      )}
      <button
        type="submit"
        disabled={isPending}
        className="rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {isPending ? "Saving..." : "Save resource"}
      </button>
    </form>
  );
}
