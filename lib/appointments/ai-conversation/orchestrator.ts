import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Anthropic from "@anthropic-ai/sdk";
import type { Database } from "@/lib/supabase/database.types";
import { lookupClinic, lookupAppointment } from "../ai-core";
import { anthropicToolDefinitions } from "./tools";
import { executeTool, type ToolExecutionContext } from "./tool-executor";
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

type Client = SupabaseClient<Database>;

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
  params: { businessSlug: string; conversationId?: string; message: string; now?: Date },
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
  };

  let finalReply: string | null = null;
  let escalated = conversation.status === "escalated";
  let bookedAppointmentId = conversation.appointmentId;
  let latestOfferedSlots = conversation.lastOfferedSlots;
  let lastToolCall: string | null = null;
  let lastToolResultSummary: string | null = null;
  let newIdentity: { appointmentId: string; accessToken: string } | null = null;
  let identityCleared = false;
  let successThisTurn: "booked" | "rescheduled" | "cancelled" | null = null;
  let latestServiceId = gatheredServiceId;

  const anthropic = getAnthropicClient();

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
        finalReply = textFromResponse(response) || safeFallbackReply();
        break;
      }

      messages.push({ role: "assistant", content: response.content });

      const toolResultBlocks: Anthropic.ToolResultBlockParam[] = [];
      for (const toolUse of toolUseBlocks) {
        const outcome = await executeTool(toolUse.name, toolUse.input, toolContext);
        lastToolCall = outcome.toolName;
        lastToolResultSummary = JSON.stringify(outcome.resultForModel).slice(0, 500);

        if (outcome.offeredSlots) {
          latestOfferedSlots = outcome.offeredSlots;
          toolContext.previouslyOfferedSlots = outcome.offeredSlots;
        }
        if (outcome.usedServiceId) {
          latestServiceId = outcome.usedServiceId;
          toolContext.lastServiceId = outcome.usedServiceId;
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
  } catch {
    finalReply = safeFallbackReply();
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
  }

  await appendMessage(supabase, {
    conversationId: conversation.id,
    businessId: clinic.businessId,
    role: "assistant",
    content: finalReply,
    toolName: lastToolCall ?? undefined,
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
