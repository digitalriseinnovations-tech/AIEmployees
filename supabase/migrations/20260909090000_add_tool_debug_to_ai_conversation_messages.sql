-- T-014.3: minimal, safe observability for AI tool execution, so a real
-- production orchestration failure (like the two live escalations this
-- task traced) can be diagnosed from stored data next time instead of
-- requiring a manual reproduction script.
--
-- Reuses the existing ai_conversation_messages table rather than a new
-- observability table or the unrelated audit_events table (that one is
-- scoped to human actor events -- business.created, user.signed_out -- and
-- written only through a narrow-typed SECURITY DEFINER RPC keyed to an
-- authenticated actor_user_id, a poor fit for a service-role-driven,
-- per-tool-call debug trail). One nullable jsonb column, populated only on
-- the assistant message a turn already writes -- no new row, no new table.
--
-- Deliberately excludes anything sensitive: no patient name/email/phone,
-- no raw model prompts or full tool arguments, no secrets. Just: which
-- tool, whether it succeeded, a small fixed error-category enum, duration,
-- whether an appointment was actually created, and its id (already exposed
-- elsewhere in this same API's response, not newly sensitive here).

alter table public.ai_conversation_messages
  add column tool_debug jsonb;

comment on column public.ai_conversation_messages.tool_debug is
  'Optional array of sanitized per-tool-call execution records for this turn: [{toolName, status, errorCategory, durationMs, appointmentCreated, appointmentId}]. Never contains patient PII, raw model prompts, or secrets. Null for a turn with no tool calls.';
