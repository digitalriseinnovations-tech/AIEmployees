"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setResourceServiceCapabilityAction } from "@/lib/appointments/actions/resources";

export function CapabilityCheckbox({
  resourceId,
  serviceId,
  initiallyEnabled,
  label,
}: {
  resourceId: string;
  serviceId: string;
  initiallyEnabled: boolean;
  label: string;
}) {
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={enabled}
        disabled={isPending}
        onChange={(event) => {
          const next = event.target.checked;
          setEnabled(next);
          setError(null);
          startTransition(async () => {
            const result = await setResourceServiceCapabilityAction(resourceId, serviceId, next);
            if (!result.ok) {
              setEnabled(!next);
              setError("Could not update this connection. Please try again.");
              return;
            }
            router.refresh();
          });
        }}
      />
      {label}
      {error && <span className="text-red-600">{error}</span>}
    </label>
  );
}
