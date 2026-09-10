"use client";

import { useActionState } from "react";
import { upsertResourceAction } from "@/lib/appointments/actions/resources";
import type { ResourceActionResult } from "@/lib/appointments/actions/resources-internal";
import { TagInput } from "./tag-input";
import { PractitionerPhotoUploader } from "./practitioner-photo-uploader";
import { ActiveToggle } from "./active-toggle";
import { SectionHeader, TextField, TextareaField, SelectField, Button, FormError } from "../_components/ui";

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

        <TextField label="Full name" name="name" required defaultValue={existingResource?.name ?? ""} error={!state?.ok ? state?.fieldErrors?.name : undefined} />

        <SelectField label="Type" name="resourceType" required defaultValue={existingResource?.resource_type ?? "person"} error={!state?.ok ? state?.fieldErrors?.resourceType : undefined}>
          <option value="person">Person</option>
          <option value="asset">Asset</option>
        </SelectField>

        <TextField
          label="Professional title / role"
          name="title"
          placeholder="e.g. Physiotherapist"
          defaultValue={existingResource?.title ?? ""}
          helperText="Optional."
        />

        <TextareaField
          label="Short bio"
          name="bio"
          rows={3}
          placeholder="A sentence or two patients will see when booking."
          defaultValue={existingResource?.bio ?? ""}
          helperText="Optional."
        />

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

        <SelectField
          label="Team member account"
          name="linkedUserId"
          defaultValue={existingResource?.linked_user_id ?? ""}
          helperText={'Linking gives that team member their own "My Schedule" view, scoped to this practitioner\'s appointments.'}
        >
          <option value="">Not linked</option>
          {linkableMembers.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.fullName ?? m.userId}
            </option>
          ))}
        </SelectField>
      </div>

      {state?.ok === false && <FormError>{FIELD_ERROR_FALLBACK[state.reason]}</FormError>}

      <Button type="submit" variant="primary" loading={isPending} loadingText="Saving…" className="self-start">
        Save changes
      </Button>

      {existingResource && (
        <ActiveToggle resourceId={existingResource.id} initiallyActive={existingResource.is_active} />
      )}
    </form>
  );
}
