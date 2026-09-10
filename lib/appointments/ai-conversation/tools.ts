import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";

/**
 * The strict, allow-listed tool surface T-011 approved. Every tool is a
 * direct pass-through to an unmodified lib/appointments/ai-core.ts (T-010)
 * function or the new Human Escalation Manager (lib/ai/escalation.ts) --
 * no booking, availability, practitioner, reschedule, cancellation,
 * patient, or tenant logic is duplicated here. This module only defines
 * WHAT can be called and with what shape; lib/appointments/ai-conversation/
 * tool-executor.ts is what actually calls it, after validating against
 * these exact schemas.
 *
 * appointmentId/accessToken are deliberately ABSENT from every schema
 * below that would otherwise need them (lookup/reschedule/cancel) -- the
 * model is never given a parameter it could use to assert "this is my
 * appointment." Those two values, when needed, are resolved once per turn
 * by a deterministic, non-AI text scan of the visitor's own message (see
 * lib/appointments/ai-conversation/identity.ts) and injected by the tool
 * executor from the conversation record itself, never accepted as a
 * model-supplied argument. This is the concrete mechanism behind T-011's
 * "the AI must not allow someone who merely knows a patient's name to
 * modify a booking" requirement.
 */

export const TOOL_NAMES = [
  "discover_services",
  "list_practitioners",
  "find_availability",
  "confirm_booking",
  "lookup_booking",
  "reschedule_booking",
  "cancel_booking",
  "request_human_help",
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

export function isKnownTool(name: string): name is ToolName {
  return (TOOL_NAMES as readonly string[]).includes(name);
}

const relativeDate = z.enum(["today", "tomorrow", "this_weekend", "next_weekend"]);
const dayOfWeek = z.enum(["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]);
const timeOfDay = z.enum(["morning", "afternoon", "evening"]);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Must be HH:MM 24-hour time");

export const toolSchemas = {
  discover_services: z.object({}),

  list_practitioners: z.object({
    serviceId: z.string().uuid().optional(),
  }),

  find_availability: z.object({
    // Deliberately NOT .uuid()-validated (T-014.4 live evidence, same
    // reasoning as confirm_booking's serviceId below) -- the model can
    // pass a natural-language slug ("cleaning") instead of the real id
    // several turns after discover_services returned it. The executor
    // falls back to this conversation's own remembered serviceId rather
    // than failing the whole call outright.
    serviceId: z.string(),
    practitionerId: z.string().optional(),
    relativeDate: relativeDate.optional(),
    dayOfWeek: dayOfWeek.optional(),
    weekOffset: z.union([z.literal(0), z.literal(1)]).optional(),
    timeOfDay: timeOfDay.optional(),
    after: hhmm.optional(),
    before: hhmm.optional(),
  }),

  confirm_booking: z.object({
    // Deliberately NOT .uuid()-validated here (unlike every other id field
    // in this file) -- see tool-executor.ts's confirm_booking case. A model
    // can mis-transcribe an opaque id it only saw several turns earlier
    // (found live during T-011 verification); the executor falls back to
    // the server's own remembered serviceId from this conversation's most
    // recent successful find_availability call rather than hard-rejecting
    // a plausible but slightly-off string.
    serviceId: z.string().optional(),
    practitionerId: z.string().uuid(),
    startsAt: z.string().datetime({ message: "Must be an ISO timestamp, taken verbatim from an offered slot" }),
    patientType: z.enum(["new_patient", "existing_patient"]),
    contactName: z.string().trim().min(1).max(200),
    contactEmail: z.string().trim().email().max(320),
    contactPhone: z.string().trim().max(50).optional(),
  }),

  lookup_booking: z.object({}),

  reschedule_booking: z.object({
    relativeDate: relativeDate.optional(),
    dayOfWeek: dayOfWeek.optional(),
    weekOffset: z.union([z.literal(0), z.literal(1)]).optional(),
    timeOfDay: timeOfDay.optional(),
    after: hhmm.optional(),
    before: hhmm.optional(),
    newStartsAt: z.string().datetime({ message: "Must be an ISO timestamp, taken verbatim from a freshly offered slot" }).optional(),
  }),

  cancel_booking: z.object({
    reason: z.string().trim().max(500).optional(),
  }),

  request_human_help: z.object({
    reason: z.string().trim().min(1).max(300),
  }),
} satisfies Record<ToolName, z.ZodTypeAny>;

/** Anthropic Messages API tool definitions -- JSON Schema, generated from the same zod shapes above so the two can never drift apart. */
export function anthropicToolDefinitions(): Anthropic.Tool[] {
  return [
    {
      name: "discover_services",
      description: "List every real, active, publicly bookable service this clinic offers. Always call this before mentioning a specific service by name.",
      input_schema: { type: "object", properties: {} },
    },
    {
      name: "list_practitioners",
      description: "List real, active practitioners at this clinic, optionally narrowed to those who offer a given serviceId. Always call this before confirming a practitioner's name is real.",
      input_schema: {
        type: "object",
        properties: { serviceId: { type: "string", description: "A real service id from discover_services, to narrow the list." } },
      },
    },
    {
      name: "find_availability",
      description:
        "Get REAL, currently open time slots for a service. Never guess or state a time is available without calling this first. Express the patient's day/time preference structurally, never as a raw timestamp. Each returned slot includes displayDate/displayTime, already converted to the clinic's local timezone -- speak those verbatim to the patient; never compute your own conversion from startsAt/endsAt.",
      input_schema: {
        type: "object",
        properties: {
          serviceId: { type: "string", description: "A real service id from discover_services." },
          practitionerId: { type: "string", description: "A real practitioner id from list_practitioners. Omit for \"any available\"." },
          relativeDate: { type: "string", enum: relativeDate.options },
          dayOfWeek: { type: "string", enum: dayOfWeek.options },
          weekOffset: { type: "number", enum: [0, 1], description: "0 = this/next occurrence, 1 = the week after that." },
          timeOfDay: { type: "string", enum: timeOfDay.options },
          after: { type: "string", description: "24-hour HH:MM, e.g. patient said \"after 4\" -> \"16:00\"." },
          before: { type: "string", description: "24-hour HH:MM." },
        },
        required: ["serviceId"],
      },
    },
    {
      name: "confirm_booking",
      description:
        "Book the appointment. startsAt/practitionerId MUST be copied verbatim from a slot find_availability actually returned earlier in this same conversation -- never invented. Only call once the patient has clearly said they want that specific slot booked. Fields you supplied in an earlier call this conversation are remembered automatically -- you do not need to repeat them, only pass what's new. If something is still missing, the result tells you exactly which fields, so ask only for those. On success, the result includes displayDate/displayTime for the confirmed appointment, already converted to the clinic's local timezone -- your confirmation message to the patient MUST use those verbatim, never your own reading of startsAt.",
      input_schema: {
        type: "object",
        properties: {
          serviceId: { type: "string" },
          practitionerId: { type: "string", description: "The resourceId of the specific offered slot the patient chose." },
          startsAt: { type: "string", description: "Copied verbatim from an offered slot's startsAt." },
          patientType: { type: "string", enum: ["new_patient", "existing_patient"] },
          contactName: { type: "string" },
          contactEmail: { type: "string" },
          contactPhone: { type: "string" },
        },
        required: [],
      },
    },
    {
      name: "lookup_booking",
      description:
        "Look up the patient's own existing appointment. Requires the patient to have supplied their booking management link or reference code in the conversation -- if they haven't, ask them for it instead of calling this. The result includes displayDate/displayTime, already converted to the clinic's local timezone -- speak those verbatim, never your own reading of startsAt.",
      input_schema: { type: "object", properties: {} },
    },
    {
      name: "reschedule_booking",
      description:
        "Reschedule the patient's own existing appointment (same identity requirement as lookup_booking). This can only change the TIME, never the practitioner -- every option this tool offers is already with the appointment's existing practitioner, and the patient stays with that same practitioner after rescheduling. Never tell a patient rescheduling will move them to a different practitioner. TWO-STEP tool, always in this order: STEP 1 -- call with day/time preference fields and no newStartsAt, to see real open times (do NOT call find_availability for a reschedule -- this tool already looks up the right service and practitioner on its own). STEP 2 -- once the patient has picked one of the times you were just given, call this SAME tool AGAIN, this time with newStartsAt set to that exact value, to actually commit the change. Never call this repeatedly with no newStartsAt once real options have already been shown -- move straight to step 2. Every returned slot and the final committed result include displayDate/displayTime, already converted to the clinic's local timezone -- speak those verbatim, never your own reading of a raw timestamp.",
      input_schema: {
        type: "object",
        properties: {
          relativeDate: { type: "string", enum: relativeDate.options },
          dayOfWeek: { type: "string", enum: dayOfWeek.options },
          weekOffset: { type: "number", enum: [0, 1] },
          timeOfDay: { type: "string", enum: timeOfDay.options },
          after: { type: "string" },
          before: { type: "string" },
          newStartsAt: { type: "string", description: "STEP 2 ONLY. Copied verbatim from a slot this tool already offered. Setting this is what actually commits the reschedule." },
        },
      },
    },
    {
      name: "cancel_booking",
      description: "Cancel the patient's own existing appointment (same identity requirement as lookup_booking).",
      input_schema: { type: "object", properties: { reason: { type: "string" } } },
    },
    {
      name: "request_human_help",
      description:
        "Hand off to clinic staff. Use for anything outside booking/rescheduling/cancelling/looking up an appointment -- medical advice, symptoms, diagnosis, treatment, insurance, prescriptions, clinical records, a service that doesn't exist, repeated tool failures, or an explicit request for a human.",
      input_schema: { type: "object", properties: { reason: { type: "string" } }, required: ["reason"] },
    },
  ];
}
