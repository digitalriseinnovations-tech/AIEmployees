import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Anthropic from "@anthropic-ai/sdk";
import { APIConnectionTimeoutError } from "@anthropic-ai/sdk";
import type { Database } from "@/lib/supabase/database.types";
import { lookupClinic, lookupAppointment } from "../ai-core";
import { anthropicToolDefinitions } from "./tools";
import { executeTool, type ToolExecutionContext, type ToolExecutionOutcome } from "./tool-executor";
import type { BookingDraft } from "./booking-draft";
import { extractAppointmentIdentity } from "./identity";
import {
  createConversation,
  getConversation,
  getRecentMessages,
  appendMessage,
  updateConversation,
  type ConversationRecord,
} from "./conversation-store";
import { buildAppointmentAiSystemPrompt, buildAppointmentAiMessages, type ConversationTurn } from "@/lib/ai/prompt-manager";
import { escalateConversation, ESCALATION_MESSAGE } from "@/lib/ai/escalation";
import { getAnthropicClient, APPOINTMENT_AI_MODEL } from "@/lib/ai/anthropic-client";
import { localDateKey } from "./date-resolution";
import type { AvailableSlot } from "../availability";

type Client = SupabaseClient<Database>;

/**
 * T-014.6: THE root cause of the recurring excessive_tool_loop drift,
 * live-reproduced three separate times (dental demo, 2026-09-10). The
 * model often calls find_availability more than once in a single turn to
 * cover multiple candidate days/practitioners for one patient request
 * (e.g. "any day this week", "Thursday or Friday too?") -- and its OWN
 * reply to the patient can describe options from ALL of those calls. But
 * this file used to unconditionally REPLACE previouslyOfferedSlots with
 * only the MOST RECENT call's results (even an empty result for a day
 * that turned out to have nothing), silently discarding real, valid
 * slots the model had already promised the patient earlier in the same
 * turn. confirm_booking correctly refuses a slot outside
 * previouslyOfferedSlots (slot_not_offered, safe -- never a wrong
 * booking), but that forces the model to re-call find_availability to
 * recover; one recovery usually fits the round budget, a second one
 * (stacked with a missing-field round, say) exhausts it.
 *
 * The fix: the FIRST find_availability/reschedule-listing call in a turn
 * still REPLACES (a fresh turn's search correctly supersedes stale
 * cross-turn state -- this is what already correctly invalidates an
 * old selection when the patient changes date/practitioner/service
 * turn-to-turn, per T-014.6 Phase 5). Any SUBSEQUENT call within that
 * SAME turn instead MERGES with what the turn has already found, so a
 * slot mentioned earlier in the same reply stays real and bookable.
 * Deduped by (resourceId, startsAt) -- never invents a slot, only unions
 * sets the server itself already returned as genuinely available.
 */
function mergeOfferedSlots(existing: AvailableSlot[], incoming: AvailableSlot[]): AvailableSlot[] {
  const merged = [...existing];
  for (const slot of incoming) {
    if (!merged.some((s) => s.resourceId === slot.resourceId && s.startsAt === slot.startsAt)) {
      merged.push(slot);
    }
  }
  return merged;
}

/**
 * T-014.3: sanitized, structured per-tool-call diagnostics -- never
 * patient PII, raw model prompts/arguments, or secrets. Persisted on the
 * turn's own assistant message (ai_conversation_messages.tool_debug) so a
 * real production escalation like the ones this task traced can be
 * diagnosed from stored data next time without a manual reproduction
 * script. See the migration comment for the exact contract.
 */
export type ToolDebugCategory =
  | "MODEL_TOOL_ARGUMENT_ERROR"
  | "TOOL_EXECUTION_ERROR"
  | "TIMEOUT"
  | "MODEL_CONTINUED_AFTER_SUCCESS"
  | "ORCHESTRATOR_STATE_ERROR"
  | "UNKNOWN";

export type ToolDebugEntry = {
  toolName: string;
  status: "success" | "error";
  errorCategory: ToolDebugCategory | null;
  durationMs: number;
  appointmentCreated: boolean;
  appointmentId: string | null;
};

const ARGUMENT_ERROR_CODES = new Set(["invalid_arguments", "unknown_tool", "missing_fields", "slot_not_offered"]);

/** T-014.4 Phase 5: once a real transactional success has happened THIS turn, none of these may ever actually run again this turn -- see the round loop's guard below. */
const TRANSACTIONAL_TOOL_NAMES = new Set(["confirm_booking", "find_availability", "reschedule_booking", "cancel_booking"]);

/** T-014.6 Phase 3: pure, side-effect-free reads -- safe to serve from a same-turn cache on a byte-identical repeat call. Never confirm_booking/reschedule_booking/cancel_booking/request_human_help, which always execute for real. */
const READ_ONLY_CACHEABLE_TOOLS = new Set(["discover_services", "list_practitioners", "find_availability"]);

// Cost/abuse controls, per the approved T-011 sprint review §14 -- every
// number here is a hard code-enforced cap, never a prompt instruction the
// model could be talked out of.
const MAX_TURNS_PER_CONVERSATION = 20;
const MAX_TOOL_ROUNDS_PER_TURN = 4;
const MAX_OUTPUT_TOKENS = 1024;
const MAX_INPUT_LENGTH = 2000;
const MODEL_CALL_TIMEOUT_MS = 20_000;

export type OrchestratorOutcome =
  | {
      ok: true;
      conversationId: string;
      reply: string;
      status: ConversationRecord["status"];
      offeredSlots: { practitionerId: string; practitionerName: string; startsAt: string; endsAt: string }[];
      bookedAppointmentId: string | null;
    }
  | { ok: false; reason: "clinic_not_found" | "message_too_long" | "conversation_not_found" | "provider_error" };

function safeFallbackReply(): string {
  return "I'm having trouble right now -- let me get someone from the clinic to help you instead.";
}

/**
 * A code-level guarantee, not just a prompt instruction: if the tool loop
 * runs out of rounds (§ MAX_TOOL_ROUNDS_PER_TURN) WITHOUT the model ever
 * producing final text, the reply must still honestly reflect what
 * actually happened. Found live during T-011 verification: a model can
 * successfully reschedule an appointment, then keep calling the same tool
 * again anyway (a repeat call on an already-completed change correctly
 * comes back as a conflict, which the model can mistake for a new
 * problem to solve) until the round cap trips -- producing a FALSE
 * "something went wrong, escalating" message despite a real, already-
 * confirmed success sitting in the database. This function makes that
 * outcome depend on tool-executor.ts's own real results, never on
 * whether the model happened to say anything.
 */
/** Distinguishes a genuine Anthropic request timeout (MODEL_CALL_TIMEOUT_MS) from any other API/network failure, for T-014.3's tool_debug categorization -- never assumed without checking the real error type. */
function isAnthropicTimeout(err: unknown): boolean {
  return err instanceof APIConnectionTimeoutError;
}

/**
 * A deliberately narrow, high-signal pattern match -- not a general
 * sentiment classifier -- for the exact phrasing a booking-confirmation
 * claim takes ("your appointment is booked/confirmed", "you're all set").
 * Used only to gate a reply that has zero tool call backing it AND no
 * pre-existing appointment (see the toolUseBlocks.length === 0 branch
 * above) -- both conditions must hold, so this never fires on ordinary
 * conversation about an appointment that's genuinely already confirmed.
 */
const UNCONFIRMED_SUCCESS_PATTERNS = [
  /\bis booked\b/i,
  /\byou'?re (all set|booked)\b/i,
  // T-014.6 live evidence (dental demo, 2026-09-10): the model said
  // "Appointment confirmed for Tuesday..." with zero tool calls -- the
  // original /\bappointment is confirmed\b/i required "is" immediately
  // before "confirmed" and missed this. The linking verb is now optional
  // so "confirmed", "is confirmed", "has been confirmed", and "was
  // confirmed" are all caught, for both "appointment" and "booking".
  /\bappointment (?:is |has been |was )?confirmed\b/i,
  /\bbooking (?:is |has been |was )?confirmed\b/i,
  /\bconfirmed for\b/i,
  /\bhave booked\b/i,
  /\bsuccessfully booked\b/i,
  // T-014.4 live evidence (dental demo, 2026-09-10): "I have you booked"
  // slipped through the original patterns above -- "have" and "booked"
  // aren't adjacent here. Anchored on the declarative "I have/I've"
  // lead-in specifically (not just "have ... booked" anywhere) so this
  // doesn't also catch a legitimate offer like "would you like me to
  // have you booked for that time?".
  /\bI(?:'ve| have) (?:got )?you booked\b/i,
  /\bconfirmation (?:email )?has been sent\b/i,
  /\ba confirmation was (?:just )?sent\b/i,
  /\bwe have your contact details on file\b/i,
];

function looksLikeUnconfirmedSuccessClaim(text: string): boolean {
  return UNCONFIRMED_SUCCESS_PATTERNS.some((pattern) => pattern.test(text));
}

function successReplyFor(type: "booked" | "rescheduled" | "cancelled"): string {
  if (type === "booked") return "You're all set -- your appointment is confirmed. You'll receive a confirmation email shortly.";
  if (type === "rescheduled") return "Done -- your appointment has been rescheduled. You'll receive an updated confirmation email shortly.";
  return "Done -- your appointment has been cancelled.";
}

function textFromResponse(response: Anthropic.Message): string {
  return response.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
}

/**
 * Handles exactly one patient message: resolves/creates the conversation,
 * runs the tool-calling loop against the REAL Anthropic API (never a
 * scripted or simulated response), executes any tool calls through the
 * unmodified booking engine, persists the turn, and returns a reply.
 *
 * This function orchestrates; it does not decide what's true. Every fact
 * in the reply traces back to a real tool result (see tool-executor.ts) --
 * this function never invents booking state of its own.
 */
export async function handleConversationTurn(
  supabase: Client,
  params: { businessSlug: string; conversationId?: string; message: string; now?: Date; origin: string },
): Promise<OrchestratorOutcome> {
  const now = params.now ?? new Date();
  const trimmedMessage = params.message.trim();
  if (trimmedMessage.length === 0 || trimmedMessage.length > MAX_INPUT_LENGTH) {
    return { ok: false, reason: "message_too_long" };
  }

  const clinic = await lookupClinic(params.businessSlug);
  if (!clinic) return { ok: false, reason: "clinic_not_found" };

  let conversation = params.conversationId ? await getConversation(supabase, params.conversationId, clinic.businessId) : null;
  if (params.conversationId && !conversation) return { ok: false, reason: "conversation_not_found" };
  if (!conversation) conversation = await createConversation(supabase, clinic.businessId);

  if (conversation.turnCount >= MAX_TURNS_PER_CONVERSATION) {
    await escalateConversation(supabase, conversation.id, "max_turns_reached");
    return {
      ok: true,
      conversationId: conversation.id,
      reply: ESCALATION_MESSAGE,
      status: "escalated",
      offeredSlots: [],
      bookedAppointmentId: conversation.appointmentId,
    };
  }

  // Deterministic identity resolution (identity.ts) -- never model-supplied.
  // Re-verified against the real appointment on every turn it's present
  // (not just extracted once and trusted), and explicitly rejected if it
  // resolves to a DIFFERENT business than this conversation's own --
  // closing the one real cross-tenant path a token lookup alone would
  // otherwise leave open (a token is unique per appointment, not scoped
  // to the URL slug a conversation started from).
  let identity: { appointmentId: string; accessToken: string } | null = null;
  const gatheredIdentity = conversation.gatheredFields as { appointmentId?: string; accessToken?: string };
  const extractedThisTurn = extractAppointmentIdentity(trimmedMessage);
  const candidateIdentity = extractedThisTurn ?? (gatheredIdentity.appointmentId && gatheredIdentity.accessToken
    ? { appointmentId: gatheredIdentity.appointmentId, accessToken: gatheredIdentity.accessToken }
    : null);
  if (candidateIdentity) {
    const detail = await lookupAppointment(candidateIdentity.appointmentId, candidateIdentity.accessToken);
    if (detail && detail.businessId === clinic.businessId) {
      identity = candidateIdentity;
    }
  }

  // Same reasoning as identity above: remembered server-side so
  // confirm_booking has a reliable fallback if the model's own copy of
  // this opaque id drifts across turns (see tool-executor.ts).
  const gatheredServiceId = (conversation.gatheredFields as { lastServiceId?: string }).lastServiceId ?? null;
  // T-014.4: every confirm_booking field the model has ever validly
  // supplied this conversation, accumulated deterministically -- see
  // booking-draft.ts. Read the same way lastServiceId already is above.
  const gatheredBookingDraft = (conversation.gatheredFields as { bookingDraft?: BookingDraft }).bookingDraft ?? {};

  const history = await getRecentMessages(supabase, conversation.id, 20);
  await appendMessage(supabase, { conversationId: conversation.id, businessId: clinic.businessId, role: "user", content: trimmedMessage });

  const system = buildAppointmentAiSystemPrompt({ clinic, todayLocalDate: localDateKey(now, clinic.timezone) });
  const messages: Anthropic.MessageParam[] = buildAppointmentAiMessages(history as ConversationTurn[], trimmedMessage);

  const resourceNameById = new Map(clinic.resources.map((r) => [r.id, r.name]));
  const toolContext: ToolExecutionContext = {
    businessId: clinic.businessId,
    businessSlug: params.businessSlug,
    timezone: clinic.timezone,
    now,
    previouslyOfferedSlots: conversation.lastOfferedSlots,
    identity,
    resourceNameById,
    lastServiceId: gatheredServiceId,
    origin: params.origin,
    bookingDraft: gatheredBookingDraft,
  };

  let finalReply: string | null = null;
  let escalated = conversation.status === "escalated";
  let bookedAppointmentId = conversation.appointmentId;
  let latestOfferedSlots = conversation.lastOfferedSlots;
  // T-014.6: whether a find_availability/reschedule-listing call has
  // already replaced latestOfferedSlots THIS turn -- see the merge logic
  // below and mergeOfferedSlots's own doc comment for the exact bug this closes.
  let offeredSlotsReplacedThisTurn = false;
  let lastToolCall: string | null = null;
  let lastToolResultSummary: string | null = null;
  let newIdentity: { appointmentId: string; accessToken: string } | null = null;
  let identityCleared = false;
  let successThisTurn: "booked" | "rescheduled" | "cancelled" | null = null;
  let latestServiceId = gatheredServiceId;
  let latestBookingDraft = gatheredBookingDraft;
  const toolDebugEntries: ToolDebugEntry[] = [];
  /** T-014.6: scoped to this ONE handleConversationTurn call only -- never persisted, never shared across turns. */
  const readOnlyCallCache = new Map<string, ToolExecutionOutcome>();

  const anthropic = getAnthropicClient();
  const turnStartedAt = Date.now();

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS_PER_TURN; round++) {
      const response = await anthropic.messages.create(
        {
          model: APPOINTMENT_AI_MODEL,
          max_tokens: MAX_OUTPUT_TOKENS,
          system,
          messages,
          tools: anthropicToolDefinitions(),
        },
        { timeout: MODEL_CALL_TIMEOUT_MS },
      );

      const toolUseBlocks = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");

      if (toolUseBlocks.length === 0) {
        const candidateReply = textFromResponse(response) || safeFallbackReply();
        if (bookedAppointmentId === null && looksLikeUnconfirmedSuccessClaim(candidateReply)) {
          // Real, live-reproduced failure mode (T-014.3): the model can
          // claim a booking succeeded in plain text without ever calling
          // confirm_booking -- no tool_use block at all, so successThisTurn
          // is never set and bookedAppointmentId stays genuinely null. This
          // is exactly the one thing this whole AI layer must never do (see
          // the orchestrator's own module doc / T-011: "the model proposes,
          // deterministic code confirms" -- never the model's text alone).
          // Escalate honestly instead of relaying an unconfirmed claim.
          finalReply = safeFallbackReply();
          await escalateConversation(supabase, conversation.id, "model_claimed_success_without_tool_call");
          escalated = true;
          toolDebugEntries.push({
            toolName: "model_text_only",
            status: "error",
            errorCategory: "ORCHESTRATOR_STATE_ERROR",
            durationMs: Date.now() - turnStartedAt,
            appointmentCreated: false,
            appointmentId: null,
          });
        } else {
          finalReply = candidateReply;
        }
        break;
      }

      messages.push({ role: "assistant", content: response.content });

      const toolResultBlocks: Anthropic.ToolResultBlockParam[] = [];
      for (const toolUse of toolUseBlocks) {
        // T-014.4 Phase 5: "success is terminal" enforced at execution
        // time, not just in the final reply text. Once a real
        // booking/reschedule/cancellation has genuinely succeeded this
        // turn, a further find_availability/confirm_booking/reschedule/
        // cancel call is never actually run again -- it gets an inert
        // "already completed" result instead, regardless of why the model
        // asked for it again.
        if (successThisTurn && TRANSACTIONAL_TOOL_NAMES.has(toolUse.name)) {
          lastToolCall = toolUse.name;
          toolResultBlocks.push({
            type: "tool_result",
            tool_use_id: toolUse.id,
            content: JSON.stringify({ already_completed: true, message: "This request already completed successfully earlier this turn. No further booking action is needed -- just confirm the outcome to the patient." }),
          });
          toolDebugEntries.push({
            toolName: toolUse.name,
            status: "success",
            errorCategory: null,
            durationMs: 0,
            appointmentCreated: bookedAppointmentId !== null,
            appointmentId: bookedAppointmentId,
          });
          continue;
        }

        // T-014.6 Phase 3: a REDUNDANT REPEAT (the model calling a
        // read-only tool again this turn with byte-identical canonical
        // arguments) is never re-executed against the database -- these
        // three tools are pure, side-effect-free reads, so an identical
        // call within the same turn (same `now`, same DB instant) would
        // return the same real result anyway. This is never used for
        // confirm_booking/reschedule_booking/cancel_booking/
        // request_human_help (real side effects, always executed for
        // real) and never suppresses a LEGITIMATE RECHECK -- any
        // genuinely different argument (a new day, a new practitioner, a
        // new service) is a different cache key and always executes for real.
        const toolStartedAt = Date.now();
        const cacheKey = READ_ONLY_CACHEABLE_TOOLS.has(toolUse.name) ? `${toolUse.name}:${JSON.stringify(toolUse.input ?? {})}` : null;
        const cachedOutcome = cacheKey ? readOnlyCallCache.get(cacheKey) : undefined;
        const outcome = cachedOutcome ?? (await executeTool(toolUse.name, toolUse.input, toolContext));
        if (cacheKey && !cachedOutcome) readOnlyCallCache.set(cacheKey, outcome);
        const durationMs = Date.now() - toolStartedAt;
        lastToolCall = outcome.toolName;
        lastToolResultSummary = JSON.stringify(outcome.resultForModel).slice(0, 500);

        const errorCode =
          typeof outcome.resultForModel === "object" && outcome.resultForModel && "error" in outcome.resultForModel
            ? String((outcome.resultForModel as { error: unknown }).error)
            : null;
        const createdAppointmentId = outcome.bookedAppointment?.appointmentId ?? null;
        toolDebugEntries.push({
          toolName: outcome.toolName,
          status: errorCode ? "error" : "success",
          errorCategory: errorCode ? (ARGUMENT_ERROR_CODES.has(errorCode) ? "MODEL_TOOL_ARGUMENT_ERROR" : "TOOL_EXECUTION_ERROR") : null,
          durationMs,
          appointmentCreated: createdAppointmentId !== null,
          appointmentId: createdAppointmentId,
        });

        if (outcome.offeredSlots) {
          // T-014.6: first replace, subsequent-within-this-turn merge --
          // see mergeOfferedSlots's doc comment above for the exact live
          // defect this closes.
          latestOfferedSlots = offeredSlotsReplacedThisTurn ? mergeOfferedSlots(latestOfferedSlots, outcome.offeredSlots) : outcome.offeredSlots;
          offeredSlotsReplacedThisTurn = true;
          toolContext.previouslyOfferedSlots = latestOfferedSlots;
        }
        if (outcome.usedServiceId) {
          latestServiceId = outcome.usedServiceId;
          toolContext.lastServiceId = outcome.usedServiceId;
        }
        if (outcome.updatedBookingDraft) {
          latestBookingDraft = outcome.updatedBookingDraft;
          toolContext.bookingDraft = outcome.updatedBookingDraft;
        }
        if (outcome.bookedAppointment) {
          bookedAppointmentId = outcome.bookedAppointment.appointmentId;
          newIdentity = outcome.bookedAppointment;
          toolContext.identity = outcome.bookedAppointment;
          successThisTurn = "booked";
        }
        if (outcome.rescheduledAppointment) {
          newIdentity = outcome.rescheduledAppointment;
          successThisTurn = "rescheduled";
        }
        if (outcome.cancelledAppointmentId) {
          identityCleared = true;
          toolContext.identity = null;
          successThisTurn = "cancelled";
        }
        if (outcome.requestedEscalation) {
          await escalateConversation(supabase, conversation.id, outcome.requestedEscalation.reason);
          escalated = true;
        }

        toolResultBlocks.push({ type: "tool_result", tool_use_id: toolUse.id, content: JSON.stringify(outcome.resultForModel) });
      }
      messages.push({ role: "user", content: toolResultBlocks });
    }
  } catch (err) {
    finalReply = safeFallbackReply();
    toolDebugEntries.push({
      toolName: "model_call",
      status: "error",
      errorCategory: isAnthropicTimeout(err) ? "TIMEOUT" : "UNKNOWN",
      durationMs: Date.now() - turnStartedAt,
      appointmentCreated: false,
      appointmentId: null,
    });
  }

  if (finalReply === null) {
    // Exhausted MAX_TOOL_ROUNDS_PER_TURN without a final text reply -- an
    // excessive tool loop, stopped by the cap above, not left to run. If a
    // real action genuinely succeeded earlier in this same round-trip
    // (see successReplyFor's doc comment), say so honestly instead of a
    // false "something went wrong" -- the loop cap tripped on the model's
    // OWN redundant follow-up calls, not on the outcome itself, and a
    // repeat call after a real success is expected to report a conflict,
    // not a fresh problem.
    if (successThisTurn) {
      finalReply = successReplyFor(successThisTurn);
    } else {
      finalReply = safeFallbackReply();
      await escalateConversation(supabase, conversation.id, "excessive_tool_loop");
      escalated = true;
    }
  } else if (successThisTurn && escalated) {
    // T-014.3: a real booking/reschedule/cancellation genuinely succeeded
    // this turn (bookedAppointmentId/newIdentity are already set correctly
    // either way -- this never affects the real data), but the model also
    // called request_human_help in the same turn -- redundantly, or for a
    // real but separate reason (e.g. a follow-up medical question). Never
    // let whatever the model said last stand alone and risk implying the
    // booking didn't happen; lead with the guaranteed-true outcome, same
    // successReplyFor() already trusted for the loop-exhaustion case above,
    // and keep the model's own text as real additional context rather than
    // discarding it.
    finalReply = `${successReplyFor(successThisTurn)} ${finalReply}`;
    toolDebugEntries.push({
      toolName: lastToolCall ?? "request_human_help",
      status: "error",
      errorCategory: "MODEL_CONTINUED_AFTER_SUCCESS",
      durationMs: 0,
      appointmentCreated: bookedAppointmentId !== null,
      appointmentId: bookedAppointmentId,
    });
  }

  await appendMessage(supabase, {
    conversationId: conversation.id,
    businessId: clinic.businessId,
    role: "assistant",
    content: finalReply,
    toolName: lastToolCall ?? undefined,
    toolDebug: toolDebugEntries,
  });

  const gatheredFields: Record<string, unknown> = { ...conversation.gatheredFields };
  if (identityCleared) {
    delete gatheredFields.appointmentId;
    delete gatheredFields.accessToken;
  } else {
    const identityToPersist = newIdentity ?? identity;
    if (identityToPersist) {
      gatheredFields.appointmentId = identityToPersist.appointmentId;
      gatheredFields.accessToken = identityToPersist.accessToken;
    }
  }
  if (latestServiceId) gatheredFields.lastServiceId = latestServiceId;
  gatheredFields.bookingDraft = latestBookingDraft;

  await updateConversation(supabase, conversation.id, {
    gatheredFields,
    lastOfferedSlots: latestOfferedSlots,
    appointmentId: bookedAppointmentId,
    lastToolCall,
    lastToolResultSummary,
    status: escalated ? "escalated" : bookedAppointmentId ? "completed" : "active",
    turnCount: conversation.turnCount + 1,
  });

  return {
    ok: true,
    conversationId: conversation.id,
    reply: finalReply,
    status: escalated ? "escalated" : bookedAppointmentId ? "completed" : "active",
    offeredSlots: latestOfferedSlots.map((s) => ({
      practitionerId: s.resourceId,
      practitionerName: resourceNameById.get(s.resourceId) ?? "Any practitioner",
      startsAt: s.startsAt,
      endsAt: s.endsAt,
    })),
    bookedAppointmentId,
  };
}
