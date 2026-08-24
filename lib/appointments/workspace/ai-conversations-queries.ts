import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

export type AiConversationSummary = {
  id: string;
  status: string;
  currentIntent: string | null;
  escalationReason: string | null;
  appointmentId: string | null;
  turnCount: number;
  createdAt: string;
  updatedAt: string;
  lastMessagePreview: string | null;
};

export type AiConversationTranscript = AiConversationSummary & {
  messages: { id: string; role: string; content: string; createdAt: string }[];
};

/**
 * Staff-facing read of Appointment AI conversations -- how an escalation
 * (T-011 requirement #9) is actually made visible to clinic staff. No
 * "notification sent" claim anywhere here: this is a pull (staff visits
 * the Workspace), not a push (no email/SMS/in-app alert channel exists
 * yet for this), stated honestly rather than implied.
 */
/** A lightweight count, for the workspace shell's nav badge -- same data fetchAiConversations already reads, just not the full row/message join. */
export async function countEscalatedAiConversations(supabase: Client, businessId: string): Promise<number> {
  const { count } = await supabase
    .from("ai_conversations")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .eq("status", "escalated");
  return count ?? 0;
}

export async function fetchAiConversations(supabase: Client, businessId: string, filters: { status?: string } = {}): Promise<AiConversationSummary[]> {
  let query = supabase
    .from("ai_conversations")
    .select("id, status, current_intent, escalation_reason, appointment_id, turn_count, created_at, updated_at")
    .eq("business_id", businessId)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (filters.status) query = query.eq("status", filters.status);

  const { data: conversations } = await query;
  if (!conversations || conversations.length === 0) return [];

  const { data: lastMessages } = await supabase
    .from("ai_conversation_messages")
    .select("conversation_id, content, created_at")
    .in(
      "conversation_id",
      conversations.map((c) => c.id),
    )
    .order("created_at", { ascending: false });

  const previewByConversation = new Map<string, string>();
  for (const message of lastMessages ?? []) {
    if (!previewByConversation.has(message.conversation_id)) previewByConversation.set(message.conversation_id, message.content);
  }

  return conversations.map((c) => ({
    id: c.id,
    status: c.status,
    currentIntent: c.current_intent,
    escalationReason: c.escalation_reason,
    appointmentId: c.appointment_id,
    turnCount: c.turn_count,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    lastMessagePreview: previewByConversation.get(c.id)?.slice(0, 140) ?? null,
  }));
}

export async function fetchAiConversationTranscript(supabase: Client, businessId: string, conversationId: string): Promise<AiConversationTranscript | null> {
  const { data: conversation } = await supabase
    .from("ai_conversations")
    .select("id, status, current_intent, escalation_reason, appointment_id, turn_count, created_at, updated_at")
    .eq("id", conversationId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!conversation) return null;

  const { data: messages } = await supabase
    .from("ai_conversation_messages")
    .select("id, role, content, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });

  return {
    id: conversation.id,
    status: conversation.status,
    currentIntent: conversation.current_intent,
    escalationReason: conversation.escalation_reason,
    appointmentId: conversation.appointment_id,
    turnCount: conversation.turn_count,
    createdAt: conversation.created_at,
    updatedAt: conversation.updated_at,
    lastMessagePreview: null,
    messages: (messages ?? []).map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.created_at })),
  };
}
