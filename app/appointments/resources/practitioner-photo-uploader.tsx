"use client";

import { useRef, useState, useTransition } from "react";
import { uploadPractitionerPhotoAction, removePractitionerPhotoAction } from "@/lib/appointments/actions/resources";
import { PractitionerAvatar } from "../_components/ui";
import { CameraIcon, TrashIcon } from "../_components/icons";

const ERROR_MESSAGES: Record<string, string> = {
  too_large: "That image is larger than 5MB. Choose a smaller file.",
  unsupported_type: "Use a JPG, PNG, or WebP image.",
  not_permitted: "Only an owner or admin can change the practitioner photo.",
  invalid_input: "Something went wrong. Please try again.",
  server_error: "Something went wrong. Please try again.",
};

/**
 * Immediate upload on file select (not part of the main "Save changes"
 * form submit) -- matches the reference's "Change Photo"/"Remove Photo"
 * being their own actions. A local object-URL preview shows instantly
 * while the real upload is in flight, then swaps to the real stored URL
 * once uploadPractitionerPhotoAction resolves (or reverts on failure).
 */
export function PractitionerPhotoUploader({
  resourceId,
  name,
  initialPhotoUrl,
}: {
  resourceId: string;
  name: string;
  initialPhotoUrl: string | null;
}) {
  const [photoUrl, setPhotoUrl] = useState(initialPhotoUrl);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    const localPreview = URL.createObjectURL(file);
    setPreviewUrl(localPreview);

    startTransition(async () => {
      const result = await uploadPractitionerPhotoAction(resourceId, file);
      URL.revokeObjectURL(localPreview);
      setPreviewUrl(null);
      if (!result.ok) {
        setError(ERROR_MESSAGES[result.reason] ?? ERROR_MESSAGES.server_error);
        return;
      }
      setPhotoUrl(result.photoUrl);
    });
  }

  function handleRemove() {
    setError(null);
    startTransition(async () => {
      const result = await removePractitionerPhotoAction(resourceId);
      if (!result.ok) {
        setError(ERROR_MESSAGES[result.reason] ?? ERROR_MESSAGES.server_error);
        return;
      }
      setPhotoUrl(null);
    });
  }

  return (
    <div className="flex items-center gap-4">
      <PractitionerAvatar name={name} photoUrl={previewUrl ?? photoUrl} size="lg" />
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={isPending}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            <CameraIcon className="h-4 w-4" />
            {isPending ? "Uploading…" : photoUrl ? "Change photo" : "Upload photo"}
          </button>
          {photoUrl && (
            <button
              type="button"
              disabled={isPending}
              onClick={handleRemove}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              <TrashIcon className="h-4 w-4" />
              Remove
            </button>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />
        <p className="text-xs text-zinc-400">JPG, PNG, or WebP. Max size 5MB.</p>
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
