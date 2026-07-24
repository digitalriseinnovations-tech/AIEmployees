-- T-003: audit_events
--
-- Minimum safe audit foundation — only what's required for:
--   business.created, business_membership.created, user.signed_out
-- No read policy is created: nothing reads audit events yet (no UI, no
-- admin view). Writes happen exclusively through SECURITY DEFINER
-- functions (create_business_with_owner, log_audit_event) — there is no
-- direct INSERT grant for `authenticated` or `anon` on this table at all.

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses (id) on delete set null,
  actor_user_id uuid references auth.users (id) on delete set null,
  event_type text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

comment on table public.audit_events is
  'Minimum audit trail for T-003: business.created, business_membership.created, user.signed_out. business_id/actor_user_id are ON DELETE SET NULL -- an audit record should survive deletion of the business or user it references, same reasoning as businesses.created_by. Written only via SECURITY DEFINER functions, never a direct client grant.';

create index audit_events_business_id_idx on public.audit_events (business_id);
create index audit_events_actor_user_id_idx on public.audit_events (actor_user_id);
create index audit_events_event_type_idx on public.audit_events (event_type);

alter table public.audit_events enable row level security;

-- No policies yet (default-deny): nothing reads or writes this table
-- directly. All access goes through SECURITY DEFINER functions defined in
-- the next migration, which bypass RLS by design.
revoke all on public.audit_events from anon, authenticated;
