"use client";

import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createManualAppointmentAction, searchContactsAction } from "@/lib/appointments/actions/workspace";
import type { ManualBookingResult, ContactSearchResult } from "@/lib/appointments/actions/manual-booking-internal";

type Service = { id: string; name: string; duration_minutes: number };
type Resource = { id: string; name: string; title: string | null; specialty: string | null; photo_url: string | null };
type Mapping = { resource_id: string; service_id: string };
type Slot = { resourceId: string; startsAt: string; endsAt: string };

const ANY_AVAILABLE = "any";

function todayDateInputValue() {
  return new Date().toISOString().slice(0, 10);
}

function formatTime(iso: string) {
  // Explicit locale -- see appointment-drawer.tsx's formatDateTime for why
  // `undefined` risks a server/client hydration mismatch here.
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

const initialState: ManualBookingResult | null = null;

export function ManualBookingForm({
  businessId,
  services,
  resources,
  mappings,
}: {
  businessId: string;
  services: Service[];
  resources: Resource[];
  mappings: Mapping[];
}) {
  const router = useRouter();
  const [state, formAction, isPending] = useActionState(createManualAppointmentAction, initialState);

  const [serviceId, setServiceId] = useState(services[0]?.id ?? "");
  const [resourceChoice, setResourceChoice] = useState<string>(ANY_AVAILABLE);
  const [date, setDate] = useState(todayDateInputValue());
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [patientType, setPatientType] = useState<"new_patient" | "existing_patient">("new_patient");
  const [existingContactId, setExistingContactId] = useState<string | null>(null);
  const [contactQuery, setContactQuery] = useState("");
  const [contactResults, setContactResults] = useState<ContactSearchResult[]>([]);
  const [, startSearchTransition] = useTransition();
  const [, startResetTransition] = useTransition();

  const eligibleResources = useMemo(() => {
    const resourceIds = new Set(mappings.filter((m) => m.service_id === serviceId).map((m) => m.resource_id));
    return resources.filter((r) => resourceIds.has(r.id));
  }, [mappings, serviceId, resources]);

  // Derived, not synced: an out-of-scope selection (e.g. after switching
  // service) falls back to "any available" during render, so there's no
  // effect needed to keep resourceChoice validated.
  const effectiveResourceChoice =
    resourceChoice === ANY_AVAILABLE || eligibleResources.some((r) => r.id === resourceChoice) ? resourceChoice : ANY_AVAILABLE;

  useEffect(() => {
    if (!serviceId || !date) return;
    startResetTransition(() => {
      setSlotsLoading(true);
      setSelectedSlot(null);
    });
    const from = `${date}T00:00:00.000Z`;
    const to = `${date}T23:59:59.999Z`;
    const params = new URLSearchParams({ businessId, serviceId, dateFrom: from, dateTo: to });
    if (effectiveResourceChoice !== ANY_AVAILABLE) params.set("resourceId", effectiveResourceChoice);

    fetch(`/api/appointments/availability?${params.toString()}`)
      .then((res) => res.json())
      .then((body: { slots?: Slot[] }) => setSlots(body.slots ?? []))
      .catch(() => setSlots([]))
      .finally(() => setSlotsLoading(false));
  }, [businessId, serviceId, effectiveResourceChoice, date, startResetTransition]);

  // Deduplicate by displayed time for "any available" -- the first slot in
  // the already-sorted (startsAt, then resourceId) array for a given time
  // is the deterministic earliest/stable-ordered practitioner assignment.
  const displaySlots = useMemo(() => {
    const seen = new Map<string, Slot>();
    for (const slot of slots) {
      if (!seen.has(slot.startsAt)) seen.set(slot.startsAt, slot);
    }
    return [...seen.values()];
  }, [slots]);

  useEffect(() => {
    if (contactQuery.trim().length < 2) {
      startSearchTransition(() => setContactResults([]));
      return;
    }
    const handle = setTimeout(() => {
      startSearchTransition(async () => {
        const results = await searchContactsAction(contactQuery);
        setContactResults(results);
      });
    }, 250);
    return () => clearTimeout(handle);
  }, [contactQuery, startSearchTransition]);

  const service = services.find((s) => s.id === serviceId);

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="resourceId" value={selectedSlot?.resourceId ?? ""} />
      <input type="hidden" name="startsAt" value={selectedSlot?.startsAt ?? ""} />
      <input type="hidden" name="patientType" value={patientType} />
      {existingContactId && <input type="hidden" name="existingContactId" value={existingContactId} />}

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">1. Service &amp; practitioner</p>
        <label className="flex flex-col gap-1 text-sm">
          Service
          <select
            value={serviceId}
            onChange={(e) => setServiceId(e.target.value)}
            className="rounded-lg border border-zinc-200 px-3 py-2 text-sm"
          >
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.duration_minutes} min)
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Practitioner
          <select
            value={effectiveResourceChoice}
            onChange={(e) => setResourceChoice(e.target.value)}
            className="rounded-lg border border-zinc-200 px-3 py-2 text-sm"
          >
            <option value={ANY_AVAILABLE}>Any available</option>
            {eligibleResources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.title ? ` — ${r.title}` : ""}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">2. Patient type</p>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={patientType === "new_patient"}
              onChange={() => setPatientType("new_patient")}
            />
            New patient
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={patientType === "existing_patient"}
              onChange={() => setPatientType("existing_patient")}
            />
            Existing patient
          </label>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">3. Date &amp; time</p>
        <label className="flex flex-col gap-1 text-sm">
          Date
          <input
            type="date"
            value={date}
            min={todayDateInputValue()}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-zinc-200 px-3 py-2 text-sm"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          {slotsLoading && <p className="text-sm text-zinc-400">Loading availability…</p>}
          {!slotsLoading && displaySlots.length === 0 && (
            <p className="text-sm text-zinc-400">No availability for this day. Try another date.</p>
          )}
          {displaySlots.map((slot) => (
            <button
              key={slot.startsAt}
              type="button"
              onClick={() => setSelectedSlot(slot)}
              className={`rounded-lg border px-3 py-1.5 text-sm transition-colors ${
                selectedSlot?.startsAt === slot.startsAt
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-zinc-200 text-zinc-700 hover:border-zinc-400"
              }`}
            >
              {formatTime(slot.startsAt)}
            </button>
          ))}
        </div>
        {selectedSlot && effectiveResourceChoice === ANY_AVAILABLE && (
          <p className="text-xs text-zinc-500">
            Assigned to {resources.find((r) => r.id === selectedSlot.resourceId)?.name ?? "a practitioner"}.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">4. Patient details</p>
        {patientType === "existing_patient" ? (
          <div className="flex flex-col gap-2">
            <input
              type="text"
              placeholder="Search by name, email, or phone"
              value={contactQuery}
              onChange={(e) => {
                setContactQuery(e.target.value);
                setExistingContactId(null);
              }}
              className="rounded-lg border border-zinc-200 px-3 py-2 text-sm"
            />
            {contactResults.length > 0 && !existingContactId && (
              <ul className="flex flex-col divide-y divide-zinc-100 rounded-lg border border-zinc-200">
                {contactResults.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setExistingContactId(c.id);
                        setContactQuery(c.name);
                        setContactResults([]);
                      }}
                      className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-zinc-50"
                    >
                      <span className="font-medium text-zinc-900">{c.name}</span>
                      <span className="text-xs text-zinc-500">{c.email ?? c.phone ?? "No contact info"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {existingContactId && <p className="text-xs text-emerald-600">Patient selected.</p>}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm">
              Name
              <input type="text" name="newContactName" required className="rounded-lg border border-zinc-200 px-3 py-2 text-sm" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Email <span className="text-zinc-400">(optional)</span>
              <input type="email" name="newContactEmail" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Phone <span className="text-zinc-400">(optional)</span>
              <input type="tel" name="newContactPhone" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm" />
            </label>
          </div>
        )}
        <label className="flex flex-col gap-1 text-sm">
          Booking note <span className="text-zinc-400">(optional, non-clinical)</span>
          <textarea name="note" rows={2} className="rounded-lg border border-zinc-200 px-3 py-2 text-sm" />
        </label>
      </section>

      {state?.ok === false && (
        <p role="alert" className="text-sm text-red-600">
          {state.reason === "slot_conflict"
            ? "That time was just taken. Please pick another slot."
            : "Something went wrong. Please check the form and try again."}
        </p>
      )}
      {state?.ok === true && <p className="text-sm text-emerald-600">Appointment booked.</p>}

      <button
        type="submit"
        disabled={isPending || !selectedSlot || (patientType === "existing_patient" && !existingContactId)}
        className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {isPending ? "Booking…" : `Confirm appointment${service ? ` — ${service.name}` : ""}`}
      </button>

      {state?.ok === true && (
        <button
          type="button"
          onClick={() => router.push("/appointments/workspace/calendar")}
          className="text-sm text-zinc-500 underline"
        >
          Back to calendar
        </button>
      )}
    </form>
  );
}
