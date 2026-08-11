"use client";

import { useTransition } from "react";
import { markCompletedAction, markNoShowAction } from "@/lib/appointments/actions/workspace";

export function QuickActions({ appointmentId }: { appointmentId: string }) {
  const [isPending, startTransition] = useTransition();

  function run(action: (id: string) => Promise<{ ok: boolean }>) {
    startTransition(async () => {
      await action(appointmentId);
    });
  }

  return (
    <div className="flex gap-1.5">
      <button
        type="button"
        disabled={isPending}
        onClick={() => run(markCompletedAction)}
        className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
      >
        Completed
      </button>
      <button
        type="button"
        disabled={isPending}
        onClick={() => run(markNoShowAction)}
        className="rounded-md bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-200 hover:bg-red-100 disabled:opacity-40"
      >
        No-show
      </button>
    </div>
  );
}
