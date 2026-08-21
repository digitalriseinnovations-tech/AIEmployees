-- T-011: the smallest safe persisted conversation model for the Natural
-- Language Appointment AI / AI Receptionist, per the approved T-011 sprint
-- review. Deliberately NOT the older docs/runtime/01-AI-EMPLOYEE-RUNTIME.md
-- blueprint's generic Conversation Engine shape (`conversations`/`messages`
-- tables serving every future employee) -- that is a real future direction,
-- but building it now, for one employee, before a second employee proves
-- the same generic shape is actually needed, is exactly the premature
-- abstraction this project's own T-005-T-010 precedent has repeatedly
-- rejected (see docs/CAPABILITY_AUDIT.md's Platform Extraction
-- Recommendations). This is Appointment AI's own, narrow conversation
-- state -- two tables, both scoped to `ai_conversations`.
--
-- Trust boundary: a conversation belongs to an anonymous public website
-- visitor, never an authenticated platform user -- same shape as
-- `appointments`/`notification_jobs` created via the public booking flow.
-- Every write comes from the service-role admin client (the AI route
-- handler has no user session to scope to, matching
-- lib/appointments/public-booking.ts's own reasoning). Staff read access
-- (the Clinic Workspace's "AI Conversations" list, so escalations are
-- visible per T-011's requirement #9) is RLS-scoped the same way every
-- other domain table already is.
--
-- No sensitive/clinical data is ever a column here -- per T-011's explicit
-- instruction, `gathered_fields` may only ever contain the same
-- non-sensitive booking fields the structured widget already collects
-- (serviceId, resourceId, patientType, contactName/email/phone once
-- given, a resolved date/time preference) -- enforced by application code
-- writing to this column, not by a database constraint (a jsonb column
-- cannot enforce field-level content rules; the write path is the
-- enforcement point, same as `appointments.notes` already relies on
-- application-layer length caps rather than a check constraint).

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  channel text not null default 'website',
  status text not null default 'active',
  current_intent text,
  gathered_fields jsonb not null default '{}'::jsonb,
  last_offered_slots jsonb not null default '[]'::jsonb,
  appointment_id uuid,
  last_tool_call text,
  last_tool_result_summary text,
  escalation_reason text,
  turn_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_conversations_channel_check check (channel in ('website')),
  constraint ai_conversations_status_check check (status in ('active', 'escalated', 'completed', 'abandoned')),
  constraint ai_conversations_turn_count_nonnegative_check check (turn_count >= 0)
);

comment on table public.ai_conversations is
  'One row per AI Receptionist conversation with an anonymous public visitor (T-011). Not the generic multi-employee Conversation Engine described in docs/runtime/01-AI-EMPLOYEE-RUNTIME.md -- Appointment-AI-scoped only, per the smallest-safe-model precedent T-005-T-010 already established. gathered_fields holds only the same non-sensitive booking fields the structured widget already collects -- never medical/clinical data (enforced by the application write path, see this migration''s own header comment).';

comment on column public.ai_conversations.last_offered_slots is
  'The real, server-computed slots most recently shown to the visitor this conversation (resourceId/startsAt/endsAt only) -- used to validate that a confirm_booking tool call references a slot that was genuinely offered, not one the model invented. Refreshed every find_availability tool call, never accumulated.';

create index ai_conversations_business_id_idx on public.ai_conversations (business_id);
create index ai_conversations_business_id_status_idx on public.ai_conversations (business_id, status);

alter table public.ai_conversations enable row level security;

create trigger set_updated_at
  before update on public.ai_conversations
  for each row execute function public.set_updated_at();

revoke all on public.ai_conversations from anon, authenticated;

grant select on public.ai_conversations to authenticated;

create policy "ai_conversations_select_active_member"
  on public.ai_conversations for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

-- No insert/update/delete grant for authenticated or anon -- every write
-- is service-role only (the AI route handler), same as notification_jobs.

create table public.ai_conversation_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  role text not null,
  content text not null,
  tool_name text,
  created_at timestamptz not null default now(),
  constraint ai_conversation_messages_role_check check (role in ('user', 'assistant')),
  constraint ai_conversation_messages_content_length_check check (length(content) <= 4000)
);

comment on table public.ai_conversation_messages is
  'The append-only turn log for one ai_conversations row -- patient-visible text and which tool (if any) the assistant turn used, only. Never the system prompt, never raw tool-call JSON, never the full model request/response -- exactly the "smallest safe" history needed to give the model real multi-turn context and to give staff a real transcript, per T-011''s explicit "do not store unnecessary full prompts" instruction.';

create index ai_conversation_messages_conversation_id_idx on public.ai_conversation_messages (conversation_id, created_at);
create index ai_conversation_messages_business_id_idx on public.ai_conversation_messages (business_id);

alter table public.ai_conversation_messages enable row level security;

revoke all on public.ai_conversation_messages from anon, authenticated;

grant select on public.ai_conversation_messages to authenticated;

create policy "ai_conversation_messages_select_active_member"
  on public.ai_conversation_messages for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));
