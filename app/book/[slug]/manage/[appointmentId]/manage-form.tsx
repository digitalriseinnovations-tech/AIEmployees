"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PublicClinicConfig } from "@/lib/appointments/public-booking-queries";
import type { PublicAppointmentDetail } from "@/lib/appointments/public-booking";
import {
  fetchPublicAvailabilityAction,
  reschedulePublicAppointmentAction,
  cancelPublicAppointmentAction,
} from "@/lib/appointments/actions/public-booking";

type Slot = { resourceId: string; startsAt: string; endsAt: string };
type Mode = "view" | "reschedule" | "cancel";

const STATUS_LABELS: Record<string, string> = {
  confirmed: "Confirmed",
  cancelled: "Cancelled",
  completed: "Completed",
  no_show: "No-show",
};

function todayDateInputValue() {
  return new Date().toISOString().slice(0, 10);
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function formatFullDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

export function ManageBookingForm({
  clinic,
  appointment,
  serviceName,
  resourceName,
  token,
}: {
  clinic: PublicClinicConfig;
  appointment: PublicAppointmentDetail;
  serviceName: string;
  resourceName: string;
  token: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("view");

  const [date, setDate] = useState(todayDateInputValue());
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [, startSlotsTransition] = useTransition();
  const [reschedulePending, startRescheduleTransition] = useTransition();
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);

  const [reason, setReason] = useState("");
  const [cancelPending, startCancelTransition] = useTransition();
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== "reschedule") return;
    const dateFrom = `${date}T00:00:00.000Z`;
    const dateTo = `${date}T23:59:59.999Z`;
    startSlotsTransition(async () => {
      setSlotsLoading(true);
      const result = await fetchPublicAvailabilityAction({
        businessId: clinic.businessId,
        serviceId: appointment.serviceId,
        resourceId: appointment.resourceId,
        dateFrom,
        dateTo,
      });
      setSlots(result);
      setSlotsLoading(false);
    });
  }, [mode, date, clinic.businessId, appointment.serviceId, appointment.resourceId]);

  const displaySlots = useMemo(() => slots, [slots]);

  function pickNewSlot(slot: Slot) {
    setRescheduleError(null);
    startRescheduleTransition(async () => {
      const result = await reschedulePublicAppointmentAction({
        appointmentId: appointment.appointmentId,
        accessToken: token,
        newStartsAt: slot.startsAt,
      });
      if (!result.ok) {
        setRescheduleError(
          result.reason === "slot_conflict" ? "That time was just taken. Please pick another." : "Something went wrong. Please try again.",
        );
        return;
      }
      setMode("view");
      router.refresh();
    });
  }

  function submitCancel() {
    setCancelError(null);
    startCancelTransition(async () => {
      const result = await cancelPublicAppointmentAction({
        appointmentId: appointment.appointmentId,
        accessToken: token,
        reason: reason || undefined,
      });
      if (!result.ok) {
        setCancelError("Something went wrong. Please try again.");
        return;
      }
      setMode("view");
      router.refresh();
    });
  }

  const canAct = appointment.status === "confirmed";

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-zinc-200 p-5">
        <div className="flex items-center justify-between">
          <p className="font-medium text-zinc-900">{serviceName}</p>
          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-600">
            {STATUS_LABELS[appointment.status] ?? appointment.status}
          </span>
        </div>
        <p className="mt-1 text-sm text-zinc-600">with {resourceName}</p>
        <p className="mt-3 text-sm text-zinc-900">
          {formatFullDate(appointment.startsAt)} at {formatTime(appointment.startsAt)}
        </p>
        {appointment.notes && <p className="mt-2 rounded-lg bg-zinc-50 p-2 text-sm text-zinc-600">{appointment.notes}</p>}
      </div>

      {canAct && mode === "view" && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode("reschedule")}
            className="flex-1 rounded-full border border-zinc-200 px-4 py-2.5 text-sm font-medium text-zinc-700 hover:border-zinc-900"
          >
            Reschedule
          </button>
          <button
            type="button"
            onClick={() => setMode("cancel")}
            className="flex-1 rounded-full border border-zinc-200 px-4 py-2.5 text-sm font-medium text-zinc-500 hover:border-red-400 hover:text-red-600"
          >
            Cancel
          </button>
        </div>
      )}

      {!canAct && (
        <p className="text-center text-sm text-zinc-400">
          This booking is {STATUS_LABELS[appointment.status]?.toLowerCase() ?? appointment.status} and can no longer be changed here.
        </p>
      )}

      {mode === "reschedule" && (
        <section className="flex flex-col gap-4">
          <button type="button" onClick={() => setMode("view")} className="text-sm font-medium text-zinc-500 hover:text-zinc-800">
            &larr; Back
          </button>
          <h2 className="text-base font-semibold text-zinc-900">Pick a new time</h2>
          <input
            type="date"
            value={date}
            min={todayDateInputValue()}
            onChange={(e) => setDate(e.target.value)}
            className="w-full rounded-xl border border-zinc-200 px-4 py-3 text-[15px] focus:border-zinc-900 focus:outline-none"
          />
          {rescheduleError && (
            <p role="alert" className="text-sm text-red-600">
              {rescheduleError}
            </p>
          )}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {slotsLoading && <p className="col-span-full text-sm text-zinc-400">Loading times…</p>}
            {!slotsLoading && displaySlots.length === 0 && (
              <p className="col-span-full text-sm text-zinc-400">No times available this day. Try another date.</p>
            )}
            {displaySlots.map((slot) => (
              <button
                key={slot.startsAt}
                type="button"
                disabled={reschedulePending}
                onClick={() => pickNewSlot(slot)}
                className="rounded-xl border border-zinc-200 px-2 py-2.5 text-sm font-medium text-zinc-700 hover:border-zinc-900 disabled:opacity-40"
              >
                {formatTime(slot.startsAt)}
              </button>
            ))}
          </div>
        </section>
      )}

      {mode === "cancel" && (
        <section className="flex flex-col gap-4">
          <button type="button" onClick={() => setMode("view")} className="text-sm font-medium text-zinc-500 hover:text-zinc-800">
            &larr; Back
          </button>
          <h2 className="text-base font-semibold text-zinc-900">Cancel this booking?</h2>
          <textarea
            placeholder="Reason (optional)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            className="w-full rounded-xl border border-zinc-200 px-4 py-3 text-[15px] focus:border-zinc-900 focus:outline-none"
          />
          {cancelError && (
            <p role="alert" className="text-sm text-red-600">
              {cancelError}
            </p>
          )}
          <button
            type="button"
            disabled={cancelPending}
            onClick={submitCancel}
            className="w-full rounded-full bg-red-600 px-6 py-3.5 text-[15px] font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {cancelPending ? "Cancelling…" : "Confirm cancellation"}
          </button>
        </section>
      )}
    </div>
  );
}
