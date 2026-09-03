"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import type { PublicClinicConfig } from "@/lib/appointments/public-booking-queries";
import {
  fetchPublicAvailabilityAction,
  fetchNextAvailablePerResourceAction,
  holdPublicAppointmentAction,
  confirmPublicAppointmentAction,
} from "@/lib/appointments/actions/public-booking";
import { resolveDisplayTimeZone, type TimeZoneDisplayPreference } from "@/lib/appointments/timezones";
import { useVisitorTimeZone } from "./use-visitor-time-zone";
import { TimeZoneCaption, TimeZoneToggle } from "./time-zone-toggle";
import { AnyAvailableCard, PractitionerCard, PractitionerCardAvatar } from "./practitioner-card";

type Slot = { resourceId: string; startsAt: string; endsAt: string };
type Step = "service" | "practitioner" | "patient-type" | "datetime" | "contact" | "confirmed";
const ANY_AVAILABLE = "any";
const STEPS: { key: Step; label: string }[] = [
  { key: "service", label: "Service" },
  { key: "practitioner", label: "Practitioner" },
  { key: "patient-type", label: "Patient type" },
  { key: "datetime", label: "Date & Time" },
  { key: "contact", label: "Your details" },
];

function todayDateInputValue() {
  return new Date().toISOString().slice(0, 10);
}

// Explicit clinic timeZone -- without it, toLocaleTimeString/toLocaleDateString
// fall back to the BROWSER's own system timezone, which silently produces a
// wrong-looking time for any patient whose device timezone differs from the
// clinic's (e.g. an 8am-6pm business-hours slot rendering as "1:30 AM").
// Found live during T-011 verification -- the same bug pattern existed here
// before this sprint; fixed here alongside the new assistant chat UI that
// inherited it, since it's the same one-line display fix in both places.
function formatTime(iso: string, timeZone: string) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
}

function formatFullDate(iso: string, timeZone: string) {
  return new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone });
}

export const CARD = "rounded-2xl border border-zinc-200 bg-white p-4 text-left shadow-sm transition-all hover:border-zinc-900 hover:shadow-md";
export const CARD_SELECTED = "rounded-2xl border-2 border-zinc-900 bg-white p-4 text-left shadow-sm";
const PRIMARY_BUTTON =
  "w-full rounded-full bg-zinc-900 px-6 py-3.5 text-[15px] font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40";
const SECONDARY_BUTTON = "text-sm font-medium text-zinc-500 hover:text-zinc-800";
const INPUT = "w-full rounded-xl border border-zinc-200 px-4 py-3 text-[15px] focus:border-zinc-900 focus:outline-none";

export function BookingFlow({ clinic }: { clinic: PublicClinicConfig }) {
  const visitorTimeZone = useVisitorTimeZone();
  const [tzPreference, setTzPreference] = useState<TimeZoneDisplayPreference>("business");
  const timeZone = resolveDisplayTimeZone(tzPreference, clinic.timezone, visitorTimeZone);

  const [step, setStep] = useState<Step>("service");
  const [serviceId, setServiceId] = useState<string>("");
  const [resourceChoice, setResourceChoice] = useState<string>(ANY_AVAILABLE);
  const [patientType, setPatientType] = useState<"new_patient" | "existing_patient">("new_patient");

  const [date, setDate] = useState(todayDateInputValue());
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [, startSlotsTransition] = useTransition();

  const [hold, setHold] = useState<{ appointmentId: string; accessToken: string; heldUntil: string; resourceId: string; startsAt: string } | null>(
    null,
  );
  const [holdError, setHoldError] = useState<string | null>(null);
  const [holdPending, startHoldTransition] = useTransition();

  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [note, setNote] = useState("");
  const [confirmPending, startConfirmTransition] = useTransition();
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ appointmentId: string; accessToken: string } | null>(null);

  const service = clinic.services.find((s) => s.id === serviceId);
  const eligibleResources = useMemo(() => {
    const ids = new Set(clinic.resourceServiceLinks.filter((l) => l.serviceId === serviceId).map((l) => l.resourceId));
    return clinic.resources.filter((r) => ids.has(r.id));
  }, [clinic, serviceId]);

  // undefined = not fetched yet ("Checking availability…"), null = fetched
  // but genuinely nothing in the window -- both real states the card
  // distinguishes, never fabricated (T-013 Phase 5).
  const [nextAvailableByResource, setNextAvailableByResource] = useState<Record<string, string | null>>({});
  const [, startNextAvailableTransition] = useTransition();
  useEffect(() => {
    if (step !== "practitioner" || !serviceId) return;
    let cancelled = false;
    startNextAvailableTransition(async () => {
      setNextAvailableByResource({});
      const results = await fetchNextAvailablePerResourceAction({
        businessId: clinic.businessId,
        serviceId,
        resourceIds: eligibleResources.map((r) => r.id),
      });
      if (cancelled) return;
      const next: Record<string, string | null> = {};
      for (const entry of results) next[entry.resourceId] = entry.nextAvailableAt;
      setNextAvailableByResource(next);
    });
    return () => {
      cancelled = true;
    };
  }, [step, serviceId, clinic.businessId, eligibleResources]);

  useEffect(() => {
    if (step !== "datetime" || !serviceId) return;
    const dateFrom = `${date}T00:00:00.000Z`;
    const dateTo = `${date}T23:59:59.999Z`;
    startSlotsTransition(async () => {
      setSlotsLoading(true);
      const result = await fetchPublicAvailabilityAction({
        businessId: clinic.businessId,
        serviceId,
        resourceId: resourceChoice === ANY_AVAILABLE ? undefined : resourceChoice,
        dateFrom,
        dateTo,
      });
      setSlots(result);
      setSlotsLoading(false);
    });
  }, [step, clinic.businessId, serviceId, resourceChoice, date]);

  const displaySlots = useMemo(() => {
    const seen = new Map<string, Slot>();
    for (const slot of slots) if (!seen.has(slot.startsAt)) seen.set(slot.startsAt, slot);
    return [...seen.values()];
  }, [slots]);

  function pickSlot(slot: Slot) {
    setHoldError(null);
    startHoldTransition(async () => {
      const result = await holdPublicAppointmentAction({
        businessId: clinic.businessId,
        serviceId,
        resourceId: slot.resourceId,
        startsAt: slot.startsAt,
        patientType,
      });
      if (!result.ok) {
        setHoldError(
          result.reason === "slot_conflict"
            ? "That time was just taken. Please pick another."
            : "Something went wrong. Please try another time.",
        );
        setSlots((prev) => prev.filter((s) => s.startsAt !== slot.startsAt || s.resourceId !== slot.resourceId));
        return;
      }
      setHold({
        appointmentId: result.value.appointmentId,
        accessToken: result.value.accessToken,
        heldUntil: result.value.heldUntil,
        resourceId: slot.resourceId,
        startsAt: slot.startsAt,
      });
      setStep("contact");
    });
  }

  function submitContact() {
    if (!hold) return;
    setConfirmError(null);
    startConfirmTransition(async () => {
      const result = await confirmPublicAppointmentAction({
        appointmentId: hold.appointmentId,
        accessToken: hold.accessToken,
        contactName,
        contactEmail,
        contactPhone: contactPhone || undefined,
        notes: note || undefined,
      });
      if (!result.ok) {
        setConfirmError(
          result.reason === "not_an_active_hold"
            ? "Your held time expired. Please choose a time again."
            : "Something went wrong. Please check your details and try again.",
        );
        if (result.reason === "not_an_active_hold") {
          setHold(null);
          setStep("datetime");
        }
        return;
      }
      setConfirmed({ appointmentId: result.value.appointmentId, accessToken: hold.accessToken });
      setStep("confirmed");
    });
  }

  const heldResource = hold ? clinic.resources.find((r) => r.id === hold.resourceId) : undefined;
  const heldResourceName = heldResource?.name ?? "your practitioner";
  const currentStepIndex = STEPS.findIndex((s) => s.key === step);

  return (
    <div className="flex flex-col gap-6">
      {step !== "confirmed" && (
        <div className="flex items-center">
          {STEPS.map((s, i) => (
            <div key={s.key} className="flex flex-1 items-center last:flex-initial">
              <div className="flex flex-col items-center gap-1">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                    currentStepIndex > i
                      ? "bg-zinc-900 text-white"
                      : currentStepIndex === i
                        ? "bg-zinc-900 text-white ring-4 ring-zinc-200"
                        : "bg-zinc-100 text-zinc-400"
                  }`}
                >
                  {currentStepIndex > i ? "✓" : i + 1}
                </span>
                <span className={`hidden text-[11px] font-medium sm:block ${currentStepIndex >= i ? "text-zinc-900" : "text-zinc-400"}`}>
                  {s.label}
                </span>
              </div>
              {i < STEPS.length - 1 && (
                <div className={`mx-1 h-0.5 flex-1 rounded-full ${currentStepIndex > i ? "bg-zinc-900" : "bg-zinc-100"}`} />
              )}
            </div>
          ))}
        </div>
      )}

      {step === "service" && (
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold text-zinc-900">What can we help you with?</h2>
          <div className="flex flex-col gap-2.5">
            {clinic.services.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setServiceId(s.id);
                  setResourceChoice(ANY_AVAILABLE);
                  setStep("practitioner");
                }}
                className={CARD}
              >
                <p className="font-medium text-zinc-900">{s.name}</p>
                <p className="mt-0.5 text-sm text-zinc-500">{s.durationMinutes} minutes</p>
                {s.description && <p className="mt-1 text-sm text-zinc-500">{s.description}</p>}
              </button>
            ))}
            {clinic.services.length === 0 && <p className="text-sm text-zinc-400">No services are available to book right now.</p>}
          </div>
        </section>
      )}

      {step === "practitioner" && (
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold text-zinc-900">Choose a practitioner</h2>
          <div className="flex flex-col gap-3">
            <AnyAvailableCard
              selected={resourceChoice === ANY_AVAILABLE}
              onSelect={() => setResourceChoice(ANY_AVAILABLE)}
              nextAvailableAt={nextAvailableByResource[ANY_AVAILABLE]}
              timeZone={timeZone}
              now={new Date()}
            />
            {eligibleResources.map((r) => (
              <PractitionerCard
                key={r.id}
                resource={r}
                selected={resourceChoice === r.id}
                onSelect={() => setResourceChoice(r.id)}
                nextAvailableAt={nextAvailableByResource[r.id]}
                timeZone={timeZone}
                now={new Date()}
              />
            ))}
          </div>
          <div className="flex items-center justify-between pt-1">
            <button type="button" onClick={() => setStep("service")} className={SECONDARY_BUTTON}>
              &larr; Back
            </button>
            <button
              type="button"
              disabled={!resourceChoice}
              onClick={() => setStep("patient-type")}
              className="rounded-full bg-zinc-900 px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Continue &rarr;
            </button>
          </div>
        </section>
      )}

      {step === "patient-type" && (
        <section className="flex flex-col gap-4">
          <button type="button" onClick={() => setStep("practitioner")} className={SECONDARY_BUTTON}>
            &larr; Back
          </button>
          <h2 className="text-lg font-semibold text-zinc-900">Have you visited us before?</h2>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => {
                setPatientType("new_patient");
                setStep("datetime");
              }}
              className={patientType === "new_patient" ? CARD_SELECTED : CARD}
            >
              <p className="font-medium text-zinc-900">No, I&apos;m a new patient</p>
            </button>
            <button
              type="button"
              onClick={() => {
                setPatientType("existing_patient");
                setStep("datetime");
              }}
              className={patientType === "existing_patient" ? CARD_SELECTED : CARD}
            >
              <p className="font-medium text-zinc-900">Yes, I&apos;ve been here before</p>
            </button>
          </div>
        </section>
      )}

      {step === "datetime" && (
        <section className="flex flex-col gap-4">
          <button type="button" onClick={() => setStep("patient-type")} className={SECONDARY_BUTTON}>
            &larr; Back
          </button>
          <h2 className="text-lg font-semibold text-zinc-900">Pick a time</h2>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TimeZoneCaption effectiveTimeZone={timeZone} businessTimeZone={clinic.timezone} />
            <TimeZoneToggle
              businessTimeZone={clinic.timezone}
              visitorTimeZone={visitorTimeZone}
              preference={tzPreference}
              onChange={setTzPreference}
            />
          </div>
          <input
            type="date"
            value={date}
            min={todayDateInputValue()}
            onChange={(e) => setDate(e.target.value)}
            className={INPUT}
          />
          {holdError && (
            <p role="alert" className="text-sm text-red-600">
              {holdError}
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
                disabled={holdPending}
                onClick={() => pickSlot(slot)}
                className="rounded-xl border border-zinc-200 px-2 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:border-zinc-900 disabled:opacity-40"
              >
                {formatTime(slot.startsAt, timeZone)}
              </button>
            ))}
          </div>
        </section>
      )}

      {step === "contact" && hold && (
        <section className="flex flex-col gap-4">
          <div className="flex items-center gap-3 rounded-2xl bg-zinc-50 p-4 text-sm">
            {heldResource && <PractitionerCardAvatar name={heldResource.name} photoUrl={heldResource.photoUrl} size="compact" />}
            <div className="min-w-0">
              <p className="font-medium text-zinc-900">{service?.name}</p>
              <p className="mt-0.5 text-zinc-500">
                {formatFullDate(hold.startsAt, timeZone)} at {formatTime(hold.startsAt, timeZone)}
              </p>
              <p className="text-zinc-500">with {heldResourceName}</p>
            </div>
          </div>
          <h2 className="text-lg font-semibold text-zinc-900">Your details</h2>
          <div className="flex flex-col gap-3">
            <input
              type="text"
              placeholder="Full name"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              className={INPUT}
              required
            />
            <input
              type="email"
              placeholder="Email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              className={INPUT}
              required
            />
            <input
              type="tel"
              placeholder="Phone (optional)"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              className={INPUT}
            />
            <textarea
              placeholder="Anything we should know? (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className={INPUT}
            />
          </div>
          {confirmError && (
            <p role="alert" className="text-sm text-red-600">
              {confirmError}
            </p>
          )}
          <button
            type="button"
            disabled={confirmPending || !contactName.trim() || !contactEmail.trim()}
            onClick={submitContact}
            className={PRIMARY_BUTTON}
          >
            {confirmPending ? "Booking…" : "Confirm booking"}
          </button>
          <button type="button" onClick={() => setStep("datetime")} className={SECONDARY_BUTTON}>
            &larr; Choose a different time
          </button>
        </section>
      )}

      {step === "confirmed" && hold && confirmed && (
        <section className="flex flex-col items-center gap-4 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-600">
            ✓
          </div>
          <h2 className="text-xl font-semibold text-zinc-900">You&apos;re booked</h2>
          <div className="flex w-full items-center gap-3 rounded-2xl border border-zinc-200 p-5 text-left">
            {heldResource && <PractitionerCardAvatar name={heldResource.name} photoUrl={heldResource.photoUrl} size="compact" />}
            <div className="min-w-0">
              <p className="font-medium text-zinc-900">{service?.name}</p>
              <p className="mt-1 text-sm text-zinc-600">with {heldResourceName}</p>
              <p className="mt-1 text-sm text-zinc-600">{clinic.businessName}</p>
              <p className="mt-3 text-sm text-zinc-900">
                {formatFullDate(hold.startsAt, timeZone)} at {formatTime(hold.startsAt, timeZone)}
              </p>
              <p className="mt-3 text-xs text-zinc-400">Reference: {confirmed.appointmentId.slice(0, 8).toUpperCase()}</p>
            </div>
          </div>
          <p className="text-sm text-zinc-500">A confirmation email is on its way to {contactEmail}.</p>
          <Link
            href={`/book/${clinic.slug}/manage/${confirmed.appointmentId}?token=${confirmed.accessToken}`}
            className="text-sm font-medium text-zinc-900 underline"
          >
            Manage this booking
          </Link>
        </section>
      )}
    </div>
  );
}
