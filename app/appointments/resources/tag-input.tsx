"use client";

import { useState } from "react";
import { CloseIcon } from "../_components/icons";

/**
 * A small chip-based tag editor for optional list fields (qualifications,
 * languages, areas of focus). Submits as a JSON-encoded array via a hidden
 * input, parsed server-side by parseTagArrayInput in resources-internal.ts.
 * Enter or comma adds the current text as a new chip; each chip has its
 * own remove button. Deliberately not a generic autocomplete/combobox --
 * the smallest maintainable implementation for a handful of free-text tags.
 */
export function TagInput({
  name,
  label,
  placeholder,
  defaultValue,
}: {
  name: string;
  label: string;
  placeholder?: string;
  defaultValue?: string[] | null;
}) {
  const [tags, setTags] = useState<string[]>(defaultValue ?? []);
  const [draft, setDraft] = useState("");

  function commitDraft() {
    const value = draft.trim();
    setDraft("");
    if (value.length === 0) return;
    setTags((prev) => (prev.includes(value) ? prev : [...prev, value]));
  }

  function removeTag(tag: string) {
    setTags((prev) => prev.filter((t) => t !== tag));
  }

  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium text-zinc-700">
        {label} <span className="font-normal text-zinc-400">(optional)</span>
      </span>
      <input type="hidden" name={name} value={JSON.stringify(tags)} />
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20">
        {tags.map((tag) => (
          <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-zinc-100 py-0.5 pl-2.5 pr-1 text-xs font-medium text-zinc-700">
            {tag}
            <button
              type="button"
              onClick={() => removeTag(tag)}
              aria-label={`Remove ${tag}`}
              className="rounded-full p-0.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
            >
              <CloseIcon className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={draft}
          placeholder={tags.length === 0 ? placeholder : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              commitDraft();
            } else if (e.key === "Backspace" && draft.length === 0 && tags.length > 0) {
              removeTag(tags[tags.length - 1]);
            }
          }}
          onBlur={commitDraft}
          className="min-w-[8rem] flex-1 border-none p-0.5 text-sm outline-none"
        />
      </div>
    </div>
  );
}
