const STATUS_STYLES: Record<string, { label: string; className: string }> = {
  draft: { label: "Draft", className: "bg-zinc-100 text-zinc-600" },
  held: { label: "Held", className: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200" },
  confirmed: { label: "Confirmed", className: "bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200" },
  reschedule_requested: { label: "Rescheduling", className: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200" },
  cancellation_requested: { label: "Cancelling", className: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200" },
  cancelled: { label: "Cancelled", className: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200" },
  completed: { label: "Completed", className: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200" },
  no_show: { label: "No-show", className: "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200" },
  expired: { label: "Expired", className: "bg-zinc-100 text-zinc-400" },
  failed: { label: "Failed", className: "bg-red-50 text-red-600" },
};

export function StatusBadge({ status }: { status: string }) {
  const style = STATUS_STYLES[status] ?? { label: status, className: "bg-zinc-100 text-zinc-600" };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${style.className}`}>
      {style.label}
    </span>
  );
}

const PATIENT_TYPE_STYLES: Record<string, { label: string; className: string }> = {
  new_patient: { label: "New patient", className: "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200" },
  existing_patient: { label: "Existing patient", className: "bg-zinc-50 text-zinc-600 ring-1 ring-inset ring-zinc-200" },
};

export function PatientTypeBadge({ patientType }: { patientType: string | null }) {
  if (!patientType) return null;
  const style = PATIENT_TYPE_STYLES[patientType];
  if (!style) return null;
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${style.className}`}>
      {style.label}
    </span>
  );
}

/** True only when appointment_events shows a real 'appointment.rescheduled' entry for this appointment -- never inferred. */
export function RescheduledBadge({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-inset ring-violet-200">
      Rescheduled
    </span>
  );
}

/** Confirmed, but ends_at has already passed with no completed/no_show set -- the practitioner-facing framing of the same "never auto-complete" rule the owner dashboard's "requiring attention" panel already enforces. */
export function LateIndicator({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="inline-flex items-center rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-200">
      Needs a status
    </span>
  );
}
