import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { AvailableSlot } from "../availability";
import type { ConversationTurn } from "@/lib/ai/prompt-manager";

type Client = SupabaseClient<Database>;

export type ConversationRecord = {
  id: string;
  businessId: string;
  status: "active" | "escalated" | "completed" | "abandoned";
  currentIntent: string | null;
  gatheredFields: Record<string, unknown>;
  lastOfferedSlots: AvailableSlot[];
  appointmentId: string | null;
  turnCount: number;
};

function toRecord(row: Database["public"]["Tables"]["ai_conversations"]["Row"]): ConversationRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    status: row.status as ConversationRecord["status"],
    currentIntent: row.current_intent,
    gatheredFields: (row.gathered_fields as Record<string, unknown>) ?? {},
    lastOfferedSlots: (row.last_offered_slots as unknown as AvailableSlot[]) ?? [],
    appointmentId: row.appointment_id,
    turnCount: row.turn_count,
  };
}

export async function createConversation(supabase: Client, businessId: string): Promise<ConversationRecord> {
  const { data, error } = await supabase.from("ai_conversations").insert({ business_id: businessId }).select("*").single();
  if (error || !data) throw new Error(`Failed to create conversation: ${error?.message}`);
  return toRecord(data);
}

/** Tenant-scoped by construction -- a conversationId from another business never resolves, regardless of what a caller passes. */
export async function getConversation(supabase: Client, conversationId: string, businessId: string): Promise<ConversationRecord | null> {
  const { data } = await supabase.from("ai_conversations").select("*").eq("id", conversationId).eq("business_id", businessId).maybeSingle();
  return data ? toRecord(data) : null;
}

export async function getRecentMessages(supabase: Client, conversationId: string, limit = 20): Promise<ConversationTurn[]> {
  const { data } = await supabase
    .from("ai_conversation_messages")
    .select("role, content, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []).reverse().map((row) => ({ role: row.role as "user" | "assistant", content: row.content }));
}

/**
 * toolDebug: optional, sanitized per-tool-call execution records for this
 * turn (T-014.3) -- never patient PII, raw prompts, or secrets; see the
 * ToolDebugEntry type in orchestrator.ts and this column's own migration
 * comment. Null for a turn with no tool calls, same as toolName.
 */
export async function appendMessage(
  supabase: Client,
  params: {
    conversationId: string;
    businessId: string;
    role: "user" | "assistant";
    content: string;
    toolName?: string;
    toolDebug?: unknown[];
  },
): Promise<void> {
  const baseRow = {
    conversation_id: params.conversationId,
    business_id: params.businessId,
    role: params.role,
    content: params.content.slice(0, 4000),
    tool_name: params.toolName ?? null,
  };
  const toolDebug = params.toolDebug && params.toolDebug.length > 0 ? (params.toolDebug as never) : null;

  const { error } = await supabase.from("ai_conversation_messages").insert({ ...baseRow, tool_debug: toolDebug });
  if (!error) return;

  // Deployment-ordering safety net, not a general-purpose retry: if this
  // environment's migration adding tool_debug (T-014.3) hasn't been
  // applied yet, the WHOLE insert above fails on an unknown column --
  // silently breaking ordinary transcript logging (content/tool_name),
  // not just the new diagnostic data, until someone notices. Retry once
  // without tool_debug so a pre-migration deploy never regresses existing
  // behavior; any other failure is logged and given up on (never thrown --
  // logging must not break the conversation turn itself), same as before.
  if (error.message.includes("tool_debug")) {
    const { error: retryError } = await supabase.from("ai_conversation_messages").insert(baseRow);
    if (retryError) console.error("[ai_conversation_messages] appendMessage insert failed even without tool_debug:", retryError.message);
    else console.error("[ai_conversation_messages] tool_debug column missing -- apply migration 20260909090000; diagnostic data for this turn was not recorded.");
    return;
  }
  console.error("[ai_conversation_messages] appendMessage insert failed:", error.message);
}

export type ConversationUpdate = {
  currentIntent?: string | null;
  gatheredFields?: Record<string, unknown>;
  lastOfferedSlots?: AvailableSlot[];
  appointmentId?: string | null;
  lastToolCall?: string | null;
  lastToolResultSummary?: string | null;
  status?: ConversationRecord["status"];
  turnCount?: number;
};

export async function updateConversation(supabase: Client, conversationId: string, update: ConversationUpdate): Promise<void> {
  const patch: Database["public"]["Tables"]["ai_conversations"]["Update"] = {};
  if (update.currentIntent !== undefined) patch.current_intent = update.currentIntent;
  if (update.gatheredFields !== undefined) patch.gathered_fields = update.gatheredFields as unknown as Database["public"]["Tables"]["ai_conversations"]["Update"]["gathered_fields"];
  if (update.lastOfferedSlots !== undefined) patch.last_offered_slots = update.lastOfferedSlots as unknown as Database["public"]["Tables"]["ai_conversations"]["Update"]["last_offered_slots"];
  if (update.appointmentId !== undefined) patch.appointment_id = update.appointmentId;
  if (update.lastToolCall !== undefined) patch.last_tool_call = update.lastToolCall;
  if (update.lastToolResultSummary !== undefined) patch.last_tool_result_summary = update.lastToolResultSummary;
  if (update.status !== undefined) patch.status = update.status;
  if (update.turnCount !== undefined) patch.turn_count = update.turnCount;
  if (Object.keys(patch).length === 0) return;
  await supabase.from("ai_conversations").update(patch).eq("id", conversationId);
}
