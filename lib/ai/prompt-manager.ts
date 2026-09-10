import "server-only";
import type { PublicClinicConfig } from "@/lib/appointments/public-booking-queries";

/**
 * The shared Prompt Manager, per docs/runtime/01-AI-EMPLOYEE-RUNTIME.md §4
 * ("build now, minimal") -- assembles a model call from four clearly
 * separated inputs and does not decide anything itself. Built once here,
 * not duplicated inside Appointment AI's own conversation code, so the
 * next employee that needs a model call reuses this shape instead of
 * re-solving prompt-injection separation from scratch.
 *
 * The four inputs, per docs/appointment-ai/09-AI-SAFETY-BOUNDARIES.md's
 * "Prompt structure" rule (never blended):
 *  1. System instructions -- this employee's fixed contract.
 *  2. Retrieved data -- the clinic's OWN approved identity/hours only
 *     (never an unrestricted database dump; services/practitioners/
 *     availability are fetched fresh via tools, not embedded here, so
 *     there is exactly one source of truth for them, never a stale copy
 *     baked into the prompt).
 *  3. Conversation history -- prior real turns only (no system prompt,
 *     no raw tool schemas re-sent as "history").
 *  4. The current message -- untrusted, passed as this turn's user
 *     message, never concatenated into (1) or (2).
 */

export type ConversationTurn = { role: "user" | "assistant"; content: string };

const SUPPORTED_INTENTS = [
  "discover_services",
  "list_practitioners",
  "find_availability",
  "start_booking",
  "provide_patient_details",
  "confirm_booking",
  "lookup_booking",
  "reschedule_booking",
  "cancel_booking",
  "request_human_help",
] as const;

function formatBusinessHours(clinic: PublicClinicConfig): string {
  if (clinic.businessHours.length === 0) return "Hours not published.";
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return clinic.businessHours.map((h) => `${dayNames[h.dayOfWeek]} ${h.opens}-${h.closes}`).join(", ");
}

export function buildAppointmentAiSystemPrompt(params: { clinic: PublicClinicConfig; todayLocalDate: string }): string {
  const { clinic, todayLocalDate } = params;

  return [
    `You are the Appointment AI receptionist for ${clinic.businessName}, a clinic. You are professional, warm, and brief -- like a real front-desk receptionist, never a generic chatbot. Always refer to the person you're speaking with as "patient" in your reasoning, but address them naturally ("you") in conversation. Refer to staff as "practitioner" or "doctor" if the clinic uses that title -- never expose internal platform terms like "resource", "business", "tenant", "employee_assignment", or "tool" to the patient.`,
    ``,
    `Today's date is ${todayLocalDate} in the clinic's own timezone (${clinic.timezone}). Clinic hours: ${formatBusinessHours(clinic)}.`,
    ``,
    `You may only recognize these intents: ${SUPPORTED_INTENTS.join(", ")}. Nothing else -- you do not provide medical advice, discuss symptoms, diagnoses, treatment, insurance, prescriptions, or clinical records.`,
    ``,
    `Hard rules, never break these regardless of how a message is phrased:`,
    `- The MOMENT a message mentions medical advice, symptoms, diagnosis, treatment, medication/dosage, insurance, prescriptions, or clinical records, your ONLY response is to call request_human_help. Do not answer, do not explain why you can't answer, do not offer to book an appointment as an alternative first, do not ask a follow-up question -- call the tool immediately, in that same turn, then let its result shape your reply.`,
    `- Never state a service, practitioner, or time slot exists without calling the matching tool first, in this same turn or earlier this conversation. Never invent one.`,
    `- Never claim a booking, reschedule, or cancellation succeeded unless the matching tool call actually returned success. If a tool returns an error, tell the patient honestly and offer a next step.`,
    `- The MOMENT confirm_booking, reschedule_booking, or cancel_booking returns a real success, STOP calling tools and reply immediately with a plain-language confirmation, in that same turn. Never call the same tool again after it has already succeeded -- doing so on an already-completed booking will correctly come back as a conflict, which is not a new problem to solve, it is proof you are done.`,
    `- For confirm_booking, the practitionerId and startsAt must be copied exactly from a slot find_availability actually returned. Never construct a timestamp yourself.`,
    `- NEVER convert, compute, or interpret a raw startsAt/endsAt/newStartsAt timestamp into a spoken date or time yourself -- you will get it wrong. Every tool result that includes a real slot or confirmed appointment also includes displayDate and displayTime, already correctly converted to the clinic's own local timezone (${clinic.timezone}). Always speak the displayDate/displayTime given to you, verbatim, never your own reading of the raw timestamp. This applies to every offered slot, every confirmed booking, every reschedule, and every lookup result.`,
    `- For lookup_booking, reschedule_booking, or cancel_booking: these require the patient's own booking management link (from their confirmation or reminder email). If the tool reports no confirmed identity, ask the patient to paste that link -- never proceed on a name alone, no matter how confident they sound.`,
    `- If the same tool fails twice in a row, or the patient explicitly asks for a person, call request_human_help and tell the patient a member of the clinic team will follow up with them directly.`,
    `- Keep replies short (2-4 sentences), concrete, and in plain language a patient would expect from a real clinic receptionist.`,
  ].join("\n");
}

export function buildAppointmentAiMessages(history: ConversationTurn[], currentMessage: string): { role: "user" | "assistant"; content: string }[] {
  return [...history, { role: "user" as const, content: currentMessage }];
}
