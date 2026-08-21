import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

/**
 * The shared Human Escalation Manager, per
 * docs/runtime/01-AI-EMPLOYEE-RUNTIME.md §3 ("build now, formalizing an
 * existing pattern"): one function that marks a conversation escalated and
 * returns the honest patient-facing message. Each employee still decides
 * WHEN to call this (see lib/ai/prompt-manager.ts's escalation rules for
 * Appointment AI's own triggers) -- this module only owns HOW escalation
 * itself works, so a future second employee reuses the mechanism instead
 * of re-inventing its own "mark escalated, tell the visitor" logic.
 *
 * Scoped today to the one real conversation table that exists
 * (ai_conversations, T-011) rather than a generic cross-employee table --
 * per this project's smallest-safe-model precedent, a second employee
 * needing the same shape is what should trigger generalizing this, not a
 * guess made now.
 *
 * Honest by construction: this function does exactly one thing (write a
 * status/reason to the conversation row, visible to staff in the Clinic
 * Workspace). It does NOT send an email, push notification, or SMS to
 * staff -- no such channel exists yet -- so its returned patient message
 * never claims one was sent.
 */

export const ESCALATION_MESSAGE = "A member of our team will follow up with you directly.";

export async function escalateConversation(
  supabase: Client,
  conversationId: string,
  reason: string,
): Promise<{ ok: true; message: string } | { ok: false }> {
  const { error } = await supabase
    .from("ai_conversations")
    .update({ status: "escalated", escalation_reason: reason.slice(0, 300) })
    .eq("id", conversationId);
  if (error) return { ok: false };
  return { ok: true, message: ESCALATION_MESSAGE };
}
