"use client";

import { useActionState } from "react";
import { upsertResourceAction } from "@/lib/appointments/actions/resources";
import type { ResourceActionResult } from "@/lib/appointments/actions/resources-internal";
import { TagInput } from "./tag-input";
import { PractitionerPhotoUploader } from "./practitioner-photo-uploader";
import { ActiveToggle } from "./active-toggle";
import { SectionHeader } from "../_components/ui";

const initialState: ResourceActionResult | null = null;

const FIELD_ERROR_FALLBACK: Record<string, string> = {
  invalid_input: "Check the highlighted fields.",
  not_permitted: "Only an owner or admin can change resources.",
  no_location: "Create the clinic location before adding a resource.",
  server_error: "Something went wrong. Please try again.",
};

export function ResourceForm({
  existingResource,
  linkableMembers,
}: {
  existingResource?: {
    id: string;
    name: string;
    resource_type: string;
    is_active: boolean;
    title: string | null;
    bio: string | null;
    photo_url: string | null;
    qualifications: string[] | null;
    languages: string[] | null;
    areas_of_focus: string[] | null;
    linked_user_id: string | null;
  };
  linkableMembers: { userId: string; fullName: string | null }[];
}) {
  const [state, formAction, isPending] = useActionState(upsertResourceAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-6">
      {existingResource && <input type="hidden" name="resourceId" value={existingResource.id} />}

      <div className="flex flex-col gap-4">
        <SectionHeader title="Practitioner profile" />

        {existingResource ? (
          <PractitionerPhotoUploader
            resourceId={existingResource.id}
            name={existingResource.name}
            initialPhotoUrl={existingResource.photo_url}
          />
        ) : (
          <p className="text-sm text-zinc-500">Save this practitioner first, then you can add a photo.</p>
        )}

        <label className="flex flex-col gap-1 text-sm">
          Full name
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
          Professional title / role <span className="text-zinc-400">(optional)</span>
          <input
            type="text"
            name="title"
            placeholder="e.g. Physiotherapist"
            defaultValue={existingResource?.title ?? ""}
            className="rounded border px-3 py-2"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          Short bio <span className="text-zinc-400">(optional)</span>
          <textarea
            name="bio"
            rows={3}
            placeholder="A sentence or two patients will see when booking."
            defaultValue={existingResource?.bio ?? ""}
            className="rounded border px-3 py-2"
          />
        </label>

        <TagInput
          name="qualifications"
          label="Qualifications / credentials"
          placeholder="e.g. BDS - University of Toronto"
          defaultValue={existingResource?.qualifications}
        />
        <TagInput
          name="languages"
          label="Languages"
          placeholder="e.g. English"
          defaultValue={existingResource?.languages}
        />
        <TagInput
          name="areasOfFocus"
          label="Areas of focus"
          placeholder="e.g. Preventive Care"
          defaultValue={existingResource?.areas_of_focus}
        />

        <label className="flex flex-col gap-1 text-sm">
          Team member account <span className="text-zinc-400">(optional)</span>
          <select
            name="linkedUserId"
            defaultValue={existingResource?.linked_user_id ?? ""}
            className="rounded border px-3 py-2"
          >
            <option value="">Not linked</option>
            {linkableMembers.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.fullName ?? m.userId}
              </option>
            ))}
          </select>
          <span className="text-xs text-zinc-500">
            Linking gives that team member their own &ldquo;My Schedule&rdquo; view, scoped to this practitioner&apos;s appointments.
          </span>
        </label>
      </div>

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
        {isPending ? "Saving..." : "Save changes"}
      </button>

      {existingResource && (
        <ActiveToggle resourceId={existingResource.id} initiallyActive={existingResource.is_active} />
      )}
    </form>
  );
}
