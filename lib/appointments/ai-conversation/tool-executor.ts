import "server-only";
import type { z } from "zod";
import type { AvailableSlot } from "../availability";
import {
  listServices,
  listPractitioners,
  listAvailableSlots,
  bookAppointment,
  rescheduleAppointment,
  cancelAppointment,
  lookupAppointment,
} from "../ai-core";
import { toolSchemas, isKnownTool, type ToolName } from "./tools";
import { resolveSearchWindow, filterSlotsByPreference, formatSlotDisplay } from "./date-resolution";
import { mergeBookingDraft, missingBookingFields, type BookingDraft } from "./booking-draft";

/**
 * Executes exactly one validated tool call. This module calls
 * lib/appointments/ai-core.ts's already-tested functions unchanged --
 * every actual booking/availability/reschedule/cancel/lookup decision is
 * still made by the same deterministic code the structured widget uses.
 * Nothing here writes SQL, computes availability from scratch, or
 * re-implements any booking rule.
 */

export type ToolExecutionContext = {
  businessId: string;
  businessSlug: string;
  timezone: string;
  now: Date;
  /** From ai_conversations.last_offered_slots -- the only slots confirm_booking/reschedule_booking may act on. */
  previouslyOfferedSlots: AvailableSlot[];
  /** Set only by a deterministic, non-AI extraction of the patient's own message text (see identity.ts) -- never model-supplied. */
  identity: { appointmentId: string; accessToken: string } | null;
  /** Real practitioner names, for readable tool results -- display only, never used for any authorization or matching decision. */
  resourceNameById: Map<string, string>;
  /** The serviceId from this conversation's most recent successful find_availability call -- confirm_booking's own fallback when the model's copy of that id drifts across turns (see confirm_booking's case). */
  lastServiceId: string | null;
  /** Real request origin, threaded from the API route through to confirm_booking/reschedule_booking/cancel_booking's confirmation/reschedule/cancellation email (T-014.3) -- never a hardcoded host. */
  origin: string;
  /** T-014.4: every confirm_booking field the model has EVER validly supplied this conversation, accumulated server-side -- see booking-draft.ts. Never model-trusted for whether it's COMPLETE; that's isBookingReady's job. */
  bookingDraft: BookingDraft;
};

export type ToolExecutionOutcome = {
  toolName: ToolName;
  /** Always a safe, JSON-serializable summary fed back to the model as the tool_result -- success data or an honest error, never a fabricated success. */
  resultForModel: unknown;
  /** Real slots this call surfaced, to be persisted as the new last_offered_slots (find_availability and reschedule-in-lookup-mode). */
  offeredSlots?: AvailableSlot[];
  /** Set only after a genuinely successful write -- the orchestrator persists this and links the conversation to the real row. */
  bookedAppointment?: { appointmentId: string; accessToken: string };
  /** Set only after a genuinely successful reschedule -- refreshes the conversation's own identity confirmation. */
  rescheduledAppointment?: { appointmentId: string; accessToken: string };
  /** Set after a genuinely successful cancel. */
  cancelledAppointmentId?: string;
  requestedEscalation?: { reason: string };
  /** The real serviceId a successful find_availability call actually used -- the orchestrator remembers this for confirm_booking's fallback. */
  usedServiceId?: string;
  /** T-014.4: the merged draft after this confirm_booking attempt (whether it completed the booking, found fields still missing, or hit a stale slot) -- the orchestrator persists this so a field, once genuinely supplied, is never lost across turns. */
  updatedBookingDraft?: BookingDraft;
};

function slotMatches(slots: AvailableSlot[], resourceId: string, startsAt: string): AvailableSlot | undefined {
  return slots.find((s) => s.resourceId === resourceId && s.startsAt === startsAt);
}

/**
 * T-014.5: the ONE shape every tool result uses to describe a real slot to
 * the model -- startsAt/endsAt remain the exact machine ISO instants
 * (never altered, never the source of truth for display), and
 * displayDate/displayTime are the SAME instant, deterministically
 * rendered in the clinic's own configured timezone via
 * formatSlotDisplay. The model is told (see prompt-manager.ts) to relay
 * displayDate/displayTime verbatim and never compute its own conversion
 * from startsAt.
 */
function slotForModel(slot: AvailableSlot, timeZone: string, resourceNameById: Map<string, string>) {
  const { displayDate, displayTime } = formatSlotDisplay(slot.startsAt, timeZone);
  return {
    practitionerId: slot.resourceId,
    practitionerName: resourceNameById.get(slot.resourceId) ?? "Unknown",
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
    displayDate,
    displayTime,
  };
}

/**
 * T-014.4 live evidence: even after being told to copy practitionerId/
 * startsAt verbatim, the model can still fabricate a human-readable
 * placeholder ("emma_lee") for the id and truncate the timestamp
 * (dropping the required "Z"). Both are real, but malformed, attempts to
 * reference an ALREADY-REAL offered slot the server already knows about
 * -- so resolve them against context.previouslyOfferedSlots by actual
 * instant + (when needed to disambiguate) a loose name match, instead of
 * just rejecting a plausible reference outright. Never invents a slot:
 * only ever returns one that was genuinely offered this conversation, and
 * only when the match is unambiguous.
 */
function resolveOfferedSlotLeniently(
  offeredSlots: AvailableSlot[],
  rawPractitionerId: unknown,
  rawStartsAt: unknown,
  resourceNameById: Map<string, string>,
): AvailableSlot | null {
  if (typeof rawStartsAt !== "string") return null;
  // Every real offered slot's startsAt is a genuine UTC instant. A model
  // that drops the trailing "Z" (live-observed) is truncating that same
  // representation, never expressing a different timezone -- so treat a
  // timestamp with no zone designator as UTC explicitly, rather than
  // letting it fall through to the JS Date parser's LOCAL-time default,
  // which would silently depend on the server process's own timezone.
  const hasZoneDesignator = /[Zz]$|[+-]\d{2}:?\d{2}$/.test(rawStartsAt.trim());
  const normalizedStartsAt = hasZoneDesignator ? rawStartsAt : `${rawStartsAt}Z`;
  const parsedTime = new Date(normalizedStartsAt).getTime();
  if (Number.isNaN(parsedTime)) return null;

  const candidates = offeredSlots.filter((s) => new Date(s.startsAt).getTime() === parsedTime);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  // More than one real practitioner has a slot at this exact instant --
  // only resolve if the model's own (even if not a valid UUID) value
  // loosely names exactly one of them.
  if (typeof rawPractitionerId === "string") {
    const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const target = normalize(rawPractitionerId);
    const named = candidates.filter((s) => {
      const name = resourceNameById.get(s.resourceId);
      return name ? normalize(name).includes(target) || target.includes(normalize(name)) : false;
    });
    if (named.length === 1) return named[0];
  }
  return null; // genuinely ambiguous -- fall through to the existing honest error
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * T-014.4: confirm_booking is parsed field-by-field instead of the generic
 * all-or-nothing schema every other tool uses below. A model omitting a
 * field it supplied several turns ago (patientType, the chosen slot) must
 * never make the WHOLE call fail -- see booking-draft.ts. And a model that
 * DOES supply a field but gets its shape wrong (a fabricated practitioner
 * name instead of the real UUID, a truncated timestamp missing its "Z" --
 * both live-observed) must not lose whatever else in that same call WAS
 * genuinely valid; each field is judged only against its own schema.
 */
const CONFIRM_BOOKING_FIELD_SCHEMAS = toolSchemas.confirm_booking.shape;

type ConfirmBookingParsedFields = Partial<BookingDraft> & { serviceId?: string };

function parseConfirmBookingFields(rawInput: unknown): { valid: ConfirmBookingParsedFields; invalidFields: { field: string; message: string }[] } {
  const input = typeof rawInput === "object" && rawInput !== null ? (rawInput as Record<string, unknown>) : {};
  const valid: Record<string, unknown> = {};
  const invalidFields: { field: string; message: string }[] = [];
  for (const [field, fieldSchema] of Object.entries(CONFIRM_BOOKING_FIELD_SCHEMAS)) {
    if (!(field in input) || input[field] === undefined) continue; // not supplied this call -- may still come from the persisted draft
    const result = (fieldSchema as z.ZodTypeAny).safeParse(input[field]);
    if (result.success) {
      valid[field] = result.data;
    } else {
      invalidFields.push({ field, message: result.error.issues.map((i) => i.message).join("; ") });
    }
  }
  return { valid: valid as ConfirmBookingParsedFields, invalidFields };
}

export async function executeTool(toolName: string, rawInput: unknown, context: ToolExecutionContext): Promise<ToolExecutionOutcome> {
  if (!isKnownTool(toolName)) {
    return { toolName: toolName as ToolName, resultForModel: { error: "unknown_tool", message: `"${toolName}" is not a tool you may call.` } };
  }

  if (toolName === "confirm_booking") {
    return executeConfirmBooking(rawInput, context);
  }

  const schema = toolSchemas[toolName];
  const parsed = schema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { toolName, resultForModel: { error: "invalid_arguments", message: parsed.error.issues.map((i) => i.message).join("; ") } };
  }

  switch (toolName) {
    case "discover_services": {
      const services = await listServices(context.businessSlug);
      return { toolName, resultForModel: { services: services.map((s) => ({ id: s.id, name: s.name, durationMinutes: s.durationMinutes })) } };
    }

    case "list_practitioners": {
      const { serviceId } = parsed.data as { serviceId?: string };
      const practitioners = await listPractitioners(context.businessSlug, serviceId);
      return { toolName, resultForModel: { practitioners: practitioners.map((p) => ({ id: p.id, name: p.name, title: p.title, specialty: p.specialty })) } };
    }

    case "find_availability": {
      const input = parsed.data as {
        serviceId: string;
        practitionerId?: string;
        relativeDate?: "today" | "tomorrow" | "this_weekend" | "next_weekend";
        dayOfWeek?: "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";
        weekOffset?: 0 | 1;
        timeOfDay?: "morning" | "afternoon" | "evening";
        after?: string;
        before?: string;
      };
      // T-014.4 live evidence: the same fallback confirm_booking already
      // has for a missing/malformed serviceId, applied here too -- a
      // model that passes a natural-language slug ("cleaning") several
      // turns after discover_services returned the real id must not fail
      // the whole call outright when this conversation already knows the
      // real one.
      const serviceId = UUID_PATTERN.test(input.serviceId) ? input.serviceId : context.lastServiceId;
      if (!serviceId) {
        return { toolName, resultForModel: { error: "missing_service_context", message: "Call discover_services again first -- the service id was not recognized." } };
      }
      const practitionerId = input.practitionerId && UUID_PATTERN.test(input.practitionerId) ? input.practitionerId : undefined;

      const window = resolveSearchWindow(context.now, context.timezone, input);
      const slots = await listAvailableSlots({
        businessId: context.businessId,
        serviceId,
        resourceId: practitionerId,
        dateFrom: window.dateFrom.toISOString(),
        dateTo: window.dateTo.toISOString(),
      });
      const filtered = filterSlotsByPreference(slots, context.timezone, {
        targetDateKey: window.targetDateKey,
        timeOfDay: input.timeOfDay,
        after: input.after,
        before: input.before,
      }).slice(0, 8);
      return {
        toolName,
        offeredSlots: filtered,
        usedServiceId: serviceId,
        resultForModel: {
          slots: filtered.map((s) => slotForModel(s, context.timezone, context.resourceNameById)),
          note: filtered.length === 0 ? "No real slots matched. Offer to widen the search or check a different day." : undefined,
        },
      };
    }

    case "lookup_booking": {
      if (!context.identity) return noIdentityResult(toolName);
      const detail = await lookupAppointment(context.identity.appointmentId, context.identity.accessToken);
      if (!detail) return { toolName, resultForModel: { error: "not_found", message: "That booking link is no longer valid." } };
      const { displayDate, displayTime } = formatSlotDisplay(detail.startsAt, context.timezone);
      return {
        toolName,
        resultForModel: { appointment: { status: detail.status, startsAt: detail.startsAt, endsAt: detail.endsAt, displayDate, displayTime } },
      };
    }

    case "reschedule_booking": {
      if (!context.identity) return noIdentityResult(toolName);
      const input = parsed.data as {
        relativeDate?: "today" | "tomorrow" | "this_weekend" | "next_weekend";
        dayOfWeek?: "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";
        weekOffset?: 0 | 1;
        timeOfDay?: "morning" | "afternoon" | "evening";
        after?: string;
        before?: string;
        newStartsAt?: string;
      };

      const detail = await lookupAppointment(context.identity.appointmentId, context.identity.accessToken);
      if (!detail) return { toolName, resultForModel: { error: "not_found", message: "That booking link is no longer valid." } };

      if (!input.newStartsAt) {
        // Phase 1: show real options for THIS appointment's own service AND
        // its own existing practitioner only -- rescheduleAppointment
        // (public_request_appointment_reschedule) can only ever move an
        // appointment's TIME, never its resource_id. Offering a different
        // practitioner's slot here would let the model tell a patient
        // "you're now with Dr. X" while the real row silently keeps the
        // original practitioner -- a genuinely misleading confirmation,
        // found live during T-011 verification. Constraining what's ever
        // OFFERED closes this without touching the deterministic RPC.
        const window = resolveSearchWindow(context.now, context.timezone, input);
        const slots = await listAvailableSlots({
          businessId: context.businessId,
          serviceId: detail.serviceId,
          resourceId: detail.resourceId,
          dateFrom: window.dateFrom.toISOString(),
          dateTo: window.dateTo.toISOString(),
        });
        const filtered = filterSlotsByPreference(slots, context.timezone, {
          targetDateKey: window.targetDateKey,
          timeOfDay: input.timeOfDay,
          after: input.after,
          before: input.before,
        }).slice(0, 8);
        return {
          toolName,
          offeredSlots: filtered,
          resultForModel: { slots: filtered.map((s) => slotForModel(s, context.timezone, context.resourceNameById)) },
        };
      }

      // Phase 2: commit, but only to a slot genuinely offered this conversation.
      const matched = context.previouslyOfferedSlots.some((s) => s.startsAt === input.newStartsAt);
      if (!matched) {
        return {
          toolName,
          resultForModel: { error: "slot_not_offered", message: "That time wasn't one I actually offered. Ask again with no newStartsAt to get real options." },
        };
      }
      const result = await rescheduleAppointment({
        appointmentId: context.identity.appointmentId,
        accessToken: context.identity.accessToken,
        newStartsAt: input.newStartsAt,
        origin: context.origin,
      });
      if (!result.ok) {
        return {
          toolName,
          resultForModel: { error: result.reason, message: "The reschedule could not be completed. Offer fresh options or escalate." },
        };
      }
      const rescheduledDisplay = formatSlotDisplay(result.value.startsAt, context.timezone);
      return {
        toolName,
        rescheduledAppointment: { appointmentId: context.identity.appointmentId, accessToken: context.identity.accessToken },
        resultForModel: { rescheduled: true, newStartsAt: result.value.startsAt, displayDate: rescheduledDisplay.displayDate, displayTime: rescheduledDisplay.displayTime },
      };
    }

    case "cancel_booking": {
      if (!context.identity) return noIdentityResult(toolName);
      const input = parsed.data as { reason?: string };
      const result = await cancelAppointment({
        appointmentId: context.identity.appointmentId,
        accessToken: context.identity.accessToken,
        reason: input.reason,
        origin: context.origin,
      });
      if (!result.ok) {
        return { toolName, resultForModel: { error: result.reason, message: "The cancellation could not be completed." } };
      }
      return {
        toolName,
        cancelledAppointmentId: context.identity.appointmentId,
        resultForModel: { cancelled: true },
      };
    }

    case "request_human_help": {
      const input = parsed.data as { reason: string };
      return { toolName, requestedEscalation: { reason: input.reason }, resultForModel: { escalated: true } };
    }
  }
}

/**
 * T-014.4: deterministic confirmation handoff. The model still must call
 * confirm_booking to trigger anything -- this never auto-books off a
 * merely-displayed slot and never fabricates confirmation intent. What it
 * fixes is the model having to perfectly restate EVERY field in one call:
 * fields are merged into this conversation's persisted draft first, and
 * only THAT merged, complete draft decides readiness -- never the
 * single call's own completeness in isolation.
 */
async function executeConfirmBooking(rawInput: unknown, context: ToolExecutionContext): Promise<ToolExecutionOutcome> {
  const toolName: ToolName = "confirm_booking";
  // T-014.4 live evidence (dental demo, 2026-09-10): the model doesn't only
  // OMIT fields across turns -- in the SAME call, it can also fabricate a
  // human-readable placeholder instead of the real practitionerId UUID
  // (e.g. "emma_lee") and truncate startsAt (dropping the required
  // trailing "Z"), rather than copying either verbatim from an offered
  // slot as instructed. A single whole-object .partial() parse discards
  // the ENTIRE call -- including genuinely valid fields like contactName/
  // contactEmail/patientType that happened to be correct in that same
  // call -- the moment ANY one field is malformed. Validating field-by-
  // field instead means a malformed practitionerId never erases an
  // already-correct contactEmail, and the model gets told EXACTLY which
  // field(s) were wrong, not a generic dump.
  const { valid, invalidFields } = parseConfirmBookingFields(rawInput);
  let remainingInvalid = invalidFields;

  // Before giving up on a malformed practitionerId/startsAt, try to
  // resolve them against a real, already-offered slot -- see
  // resolveOfferedSlotLeniently's own doc comment for why this is safe.
  const invalidFieldNames = new Set(invalidFields.map((f) => f.field));
  if (invalidFieldNames.has("practitionerId") || invalidFieldNames.has("startsAt")) {
    const rawObj = typeof rawInput === "object" && rawInput !== null ? (rawInput as Record<string, unknown>) : {};
    const resolved = resolveOfferedSlotLeniently(context.previouslyOfferedSlots, rawObj.practitionerId, rawObj.startsAt, context.resourceNameById);
    if (resolved) {
      valid.practitionerId = resolved.resourceId;
      valid.startsAt = resolved.startsAt;
      remainingInvalid = invalidFields.filter((f) => f.field !== "practitionerId" && f.field !== "startsAt");
    }
  }

  if (remainingInvalid.length > 0) {
    const mergedSoFar = mergeBookingDraft(context.bookingDraft, valid);
    return {
      toolName,
      updatedBookingDraft: mergedSoFar,
      resultForModel: {
        error: "invalid_arguments",
        invalidFields: remainingInvalid.map((f) => f.field),
        message:
          remainingInvalid.map((f) => `${f.field}: ${f.message}`).join("; ") +
          " -- copy these EXACTLY from a real find_availability/discover_services/list_practitioners result. Never invent, shorten, or simplify an id or timestamp.",
      },
    };
  }
  const incoming = valid;
  const mergedDraft = mergeBookingDraft(context.bookingDraft, incoming);

  const missing = missingBookingFields(mergedDraft);
  if (missing.length > 0) {
    return {
      toolName,
      updatedBookingDraft: mergedDraft,
      resultForModel: {
        error: "missing_fields",
        missingFields: missing,
        message: `Still missing: ${missing.join(", ")}. Ask the patient only for exactly this, then call confirm_booking again -- fields already supplied are remembered and do not need to be repeated.`,
      },
    };
  }

  const matched = slotMatches(context.previouslyOfferedSlots, mergedDraft.practitionerId!, mergedDraft.startsAt!);
  if (!matched) {
    return {
      toolName,
      updatedBookingDraft: mergedDraft,
      resultForModel: {
        error: "slot_not_offered",
        message: "That time is no longer one of the currently offered options. Call find_availability again for fresh, real options.",
      },
    };
  }

  // Same reasoning as the pre-existing lastServiceId fallback: the model
  // must recall an opaque serviceId across however many turns have passed
  // since it last saw one, and a real, live-observed failure mode is it
  // drifting slightly wrong that far out. Trust it only when well-formed;
  // otherwise fall back to this conversation's own server-remembered
  // serviceId from the find_availability call that produced the very slot
  // being booked, rather than hard-rejecting a booking whose slot match
  // already proves the right service was found.
  const serviceId = incoming.serviceId && UUID_PATTERN.test(incoming.serviceId) ? incoming.serviceId : context.lastServiceId;
  if (!serviceId) {
    return {
      toolName,
      updatedBookingDraft: mergedDraft,
      resultForModel: {
        error: "missing_service_context",
        message: "Call find_availability again first -- the service context for this booking was lost.",
      },
    };
  }

  const result = await bookAppointment({
    businessId: context.businessId,
    serviceId,
    resourceId: mergedDraft.practitionerId!,
    startsAt: mergedDraft.startsAt!,
    patientType: mergedDraft.patientType!,
    contactName: mergedDraft.contactName!,
    contactEmail: mergedDraft.contactEmail!,
    contactPhone: mergedDraft.contactPhone,
    origin: context.origin,
  });

  if (!result.ok) {
    if (result.reason === "slot_conflict") {
      // T-014.4 Phase 4: the selected slot just went stale (someone else
      // took it between it being offered and this confirm attempt). Fetch
      // REAL fresh availability right now, deterministically, rather than
      // just telling the model to go call find_availability itself -- the
      // live-observed failure mode this closes is the model re-asking the
      // patient for information it already has instead of immediately
      // offering a next real option.
      const staleStart = new Date(mergedDraft.startsAt!);
      const freshSlots = await listAvailableSlots({
        businessId: context.businessId,
        serviceId,
        resourceId: mergedDraft.practitionerId,
        dateFrom: new Date(staleStart.getTime() - 12 * 60 * 60 * 1000).toISOString(),
        dateTo: new Date(staleStart.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString(),
      });
      const fresh = freshSlots.slice(0, 8);
      return {
        toolName,
        updatedBookingDraft: mergedDraft,
        offeredSlots: fresh,
        resultForModel: {
          error: "slot_conflict",
          slots: fresh.map((s) => slotForModel(s, context.timezone, context.resourceNameById)),
          message: "That exact time was just taken by someone else. Here are fresh, real alternative times -- offer these to the patient, never the stale one.",
        },
      };
    }
    return {
      toolName,
      updatedBookingDraft: mergedDraft,
      resultForModel: {
        error: result.reason,
        message: "The booking could not be completed. Apologize and offer to try a different time, or escalate if it keeps failing.",
      },
    };
  }

  // T-014.5: this result is what the model's final confirmation reply
  // must be grounded in -- displayDate/displayTime here are the SAME
  // deterministic, clinic-timezone-aware rendering used everywhere else
  // this appointment's time is shown (see slotForModel/formatSlotDisplay).
  const { displayDate, displayTime } = formatSlotDisplay(mergedDraft.startsAt!, context.timezone);
  return {
    toolName,
    bookedAppointment: { appointmentId: result.value.appointmentId, accessToken: result.value.accessToken },
    updatedBookingDraft: {},
    resultForModel: { confirmed: true, appointmentId: result.value.appointmentId, startsAt: mergedDraft.startsAt, displayDate, displayTime },
  };
}

function noIdentityResult(toolName: ToolName): ToolExecutionOutcome {
  return {
    toolName,
    resultForModel: {
      error: "no_confirmed_identity",
      message:
        "The patient has not provided their booking management link yet. Ask them to paste the link from their confirmation or reminder email before this can proceed.",
    },
  };
}

