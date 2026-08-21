"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PublicClinicConfig } from "@/lib/appointments/public-booking-queries";
import type { PublicAppointmentDetail } from "@/lib/appointments/public-booking";
import {
  fetchPublicAvailabilityAction,
  reschedulePublicAppointmentAction,
  cancelPublicAppointmentAction,
} from "@/lib/appointments/actions/public-booking";
import { resolveDisplayTimeZone, type TimeZoneDisplayPreference } from "@/lib/appointments/timezones";
import { useVisitorTimeZone } from "../../use-visitor-time-zone";
import { TimeZoneCaption, TimeZoneToggle } from "../../time-zone-toggle";

type Slot = { resourceId: string; startsAt: string; endsAt: string };
// "reschedule" = picking a new date/time. "reschedule-review" = the
// selected slot has NOT been submitted yet -- it's shown side-by-side with
// the current time for an explicit confirm/back decision. No mutation
// happens until the visitor presses "Confirm reschedule" in that step.
type Mode = "view" | "reschedule" | "reschedule-review" | "cancel";

const STATUS_LABELS: Record<string, string> = {
  confirmed: "Confirmed",
  cancelled: "Cancelled",
  completed: "Completed",
  no_show: "No-show",
};

function todayDateInputValue() {
  return new Date().toISOString().slice(0, 10);
}

// Explicit timeZone -- without it, toLocaleTimeString/toLocaleDateString
// fall back to the BROWSER's own system timezone, which silently produces a
// wrong-looking time for any patient whose device timezone differs from the
// clinic's (e.g. a 9am-5pm business-hours slot rendering as "6:30 PM" the
// night before). This page previously had no timeZone option at all --
// the exact bug already fixed in the sibling booking-flow.tsx.
function formatTime(iso: string, timeZone: string) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
}

function formatFullDate(iso: string, timeZone: string) {
  return new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone });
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

  const visitorTimeZone = useVisitorTimeZone();
  const [tzPreference, setTzPreference] = useState<TimeZoneDisplayPreference>("business");
  const timeZone = resolveDisplayTimeZone(tzPreference, clinic.timezone, visitorTimeZone);

  const [date, setDate] = useState(todayDateInputValue());
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [, startSlotsTransition] = useTransition();
  const [proposedSlot, setProposedSlot] = useState<Slot | null>(null);
  const [reschedulePending, startRescheduleTransition] = useTransition();
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  // Belt-and-suspenders against a double "Confirm reschedule" submission
  // (e.g. a fast double-click before React re-renders the disabled button):
  // useTransition's isPending already disables the button, this ref makes
  // the guard synchronous and immediate rather than waiting on a render.
  const rescheduleSubmittedRef = useRef(false);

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

  // Step 1: select a proposed time. No API call -- this only moves to the
  // review step so the visitor can compare old vs. new before committing.
  function proposeSlot(slot: Slot) {
    setRescheduleError(null);
    setProposedSlot(slot);
    setMode("reschedule-review");
  }

  function backToSlotPicking() {
    setProposedSlot(null);
    setRescheduleError(null);
    setMode("reschedule");
  }

  // Step 2: the only place that actually mutates the appointment.
  function confirmReschedule() {
    if (!proposedSlot || rescheduleSubmittedRef.current) return;
    rescheduleSubmittedRef.current = true;
    setRescheduleError(null);
    startRescheduleTransition(async () => {
      const result = await reschedulePublicAppointmentAction({
        appointmentId: appointment.appointmentId,
        accessToken: token,
        newStartsAt: proposedSlot.startsAt,
      });
      if (!result.ok) {
        rescheduleSubmittedRef.current = false;
        setRescheduleError(
          result.reason === "slot_conflict" ? "That time was just taken. Please pick another." : "Something went wrong. Please try again.",
        );
        return;
      }
      setProposedSlot(null);
      setMode("view");
      router.refresh();
    });
  }

  function cancelRescheduleAttempt() {
    setProposedSlot(null);
    setRescheduleError(null);
    setMode("view");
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
      <div className="flex items-center justify-between gap-2">
        <TimeZoneCaption effectiveTimeZone={timeZone} businessTimeZone={clinic.timezone} />
        <TimeZoneToggle
          businessTimeZone={clinic.timezone}
          visitorTimeZone={visitorTimeZone}
          preference={tzPreference}
          onChange={setTzPreference}
        />
      </div>

      <div className="rounded-2xl border border-zinc-200 p-5">
        <div className="flex items-center justify-between">
          <p className="font-medium text-zinc-900">{serviceName}</p>
          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-600">
            {STATUS_LABELS[appointment.status] ?? appointment.status}
          </span>
        </div>
        <p className="mt-1 text-sm text-zinc-600">with {resourceName}</p>
        <p className="mt-3 text-sm text-zinc-900">
          {formatFullDate(appointment.startsAt, timeZone)} at {formatTime(appointment.startsAt, timeZone)}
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
                onClick={() => proposeSlot(slot)}
                className="rounded-xl border border-zinc-200 px-2 py-2.5 text-sm font-medium text-zinc-700 hover:border-zinc-900"
              >
                {formatTime(slot.startsAt, timeZone)}
              </button>
            ))}
          </div>
        </section>
      )}

      {mode === "reschedule-review" && proposedSlot && (
        <section className="flex flex-col gap-4">
          <button type="button" onClick={backToSlotPicking} disabled={reschedulePending} className="text-sm font-medium text-zinc-500 hover:text-zinc-800 disabled:opacity-40">
            &larr; Choose a different time
          </button>
          <h2 className="text-base font-semibold text-zinc-900">Review your new time</h2>

          <div className="flex flex-col gap-3">
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">Current time</p>
              <p className="mt-1 text-sm text-zinc-500 line-through decoration-zinc-300">
                {formatFullDate(appointment.startsAt, timeZone)} at {formatTime(appointment.startsAt, timeZone)}
              </p>
            </div>
            <div className="rounded-2xl border-2 border-zinc-900 bg-white p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">New time</p>
              <p className="mt-1 text-sm font-medium text-zinc-900">
                {formatFullDate(proposedSlot.startsAt, timeZone)} at {formatTime(proposedSlot.startsAt, timeZone)}
              </p>
            </div>
          </div>

          {rescheduleError && (
            <p role="alert" className="text-sm text-red-600">
              {rescheduleError}
            </p>
          )}

          <button
            type="button"
            disabled={reschedulePending}
            onClick={confirmReschedule}
            className="w-full rounded-full bg-zinc-900 px-6 py-3.5 text-[15px] font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {reschedulePending ? "Confirming…" : "Confirm reschedule"}
          </button>
          <button
            type="button"
            disabled={reschedulePending}
            onClick={cancelRescheduleAttempt}
            className="text-center text-sm font-medium text-zinc-500 hover:text-zinc-800 disabled:opacity-40"
          >
            Don&apos;t change my appointment
          </button>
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
