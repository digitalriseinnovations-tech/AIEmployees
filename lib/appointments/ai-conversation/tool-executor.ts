import "server-only";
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
import { resolveSearchWindow, filterSlotsByPreference } from "./date-resolution";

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
};

function slotMatches(slots: AvailableSlot[], resourceId: string, startsAt: string): AvailableSlot | undefined {
  return slots.find((s) => s.resourceId === resourceId && s.startsAt === startsAt);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function executeTool(toolName: string, rawInput: unknown, context: ToolExecutionContext): Promise<ToolExecutionOutcome> {
  if (!isKnownTool(toolName)) {
    return { toolName: toolName as ToolName, resultForModel: { error: "unknown_tool", message: `"${toolName}" is not a tool you may call.` } };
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
      const window = resolveSearchWindow(context.now, context.timezone, input);
      const slots = await listAvailableSlots({
        businessId: context.businessId,
        serviceId: input.serviceId,
        resourceId: input.practitionerId,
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
        usedServiceId: input.serviceId,
        resultForModel: {
          slots: filtered.map((s) => ({ practitionerId: s.resourceId, practitionerName: context.resourceNameById.get(s.resourceId) ?? "Unknown", startsAt: s.startsAt, endsAt: s.endsAt })),
          note: filtered.length === 0 ? "No real slots matched. Offer to widen the search or check a different day." : undefined,
        },
      };
    }

    case "confirm_booking": {
      const input = parsed.data as {
        serviceId?: string;
        practitionerId: string;
        startsAt: string;
        patientType: "new_patient" | "existing_patient";
        contactName: string;
        contactEmail: string;
        contactPhone?: string;
      };
      const matched = slotMatches(context.previouslyOfferedSlots, input.practitionerId, input.startsAt);
      if (!matched) {
        return {
          toolName,
          resultForModel: {
            error: "slot_not_offered",
            message: "That time wasn't one I actually offered this conversation. Call find_availability again for real, current options.",
          },
        };
      }
      // The model must recall an opaque serviceId across however many turns
      // have passed since it last saw one -- a real, live-observed failure
      // mode is it drifting slightly wrong that far out. Trust it only when
      // well-formed; otherwise fall back to this conversation's own
      // server-remembered serviceId from the find_availability call that
      // produced the very slot being booked, rather than hard-rejecting a
      // booking whose slot match already proves the right service was found.
      const serviceId = input.serviceId && UUID_PATTERN.test(input.serviceId) ? input.serviceId : context.lastServiceId;
      if (!serviceId) {
        return {
          toolName,
          resultForModel: {
            error: "missing_service_context",
            message: "Call find_availability again first -- the service context for this booking was lost.",
          },
        };
      }
      const result = await bookAppointment({
        businessId: context.businessId,
        serviceId,
        resourceId: input.practitionerId,
        startsAt: input.startsAt,
        patientType: input.patientType,
        contactName: input.contactName,
        contactEmail: input.contactEmail,
        contactPhone: input.contactPhone,
        origin: context.origin,
      });
      if (!result.ok) {
        return {
          toolName,
          resultForModel: {
            error: result.reason,
            message:
              result.reason === "slot_conflict"
                ? "That time was just taken by someone else. Call find_availability again and offer fresh options."
                : "The booking could not be completed. Apologize and offer to try a different time, or escalate if it keeps failing.",
          },
        };
      }
      return {
        toolName,
        bookedAppointment: { appointmentId: result.value.appointmentId, accessToken: result.value.accessToken },
        resultForModel: { confirmed: true, appointmentId: result.value.appointmentId, startsAt: input.startsAt },
      };
    }

    case "lookup_booking": {
      if (!context.identity) return noIdentityResult(toolName);
      const detail = await lookupAppointment(context.identity.appointmentId, context.identity.accessToken);
      if (!detail) return { toolName, resultForModel: { error: "not_found", message: "That booking link is no longer valid." } };
      return {
        toolName,
        resultForModel: { appointment: { status: detail.status, startsAt: detail.startsAt, endsAt: detail.endsAt } },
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
          resultForModel: { slots: filtered.map((s) => ({ practitionerId: s.resourceId, practitionerName: context.resourceNameById.get(s.resourceId) ?? "Unknown", startsAt: s.startsAt, endsAt: s.endsAt })) },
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
      return {
        toolName,
        rescheduledAppointment: { appointmentId: context.identity.appointmentId, accessToken: context.identity.accessToken },
        resultForModel: { rescheduled: true, newStartsAt: result.value.startsAt },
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

