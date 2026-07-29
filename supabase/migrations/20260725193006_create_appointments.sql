-- T-005: appointments
-- An instance of Service + Resource + Location + time range + Customer.
-- See docs/appointment-ai/03-DATA-MODEL.md and
-- docs/appointment-ai/04-BOOKING-STATE-MACHINE.md for the full state
-- machine this table implements.
--
-- ---------------------------------------------------------------------
-- KNOWN, FLAGGED DEVIATION: contact_id, lead_id, source_conversation_id
-- ---------------------------------------------------------------------
-- docs/appointment-ai/03-DATA-MODEL.md specifies these as foreign keys to
-- contacts/leads/conversations. None of those three platform tables exist
-- yet (they belong to the Lead Generation AI / Conversation Engine work,
-- not yet built in this repository). Per this task's instruction to stop
-- and report rather than silently redesign when the approved schema can't
-- be implemented exactly as specified: this is not an architectural flaw
-- in the Appointment AI design, it is a build-sequencing gap (those tables
-- simply haven't been created by an earlier task yet). The smallest
-- correction that keeps this sprint unblocked and does not invent new
-- tables outside T-005's scope: these three columns exist as plain,
-- unconstrained uuid columns now. A follow-up migration should add the
-- composite foreign keys once contacts/leads/conversations exist -- see
-- the T-005 implementation report for the exact intended constraint shape.

create extension if not exists btree_gist;

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  location_id uuid not null,
  resource_id uuid not null,
  service_id uuid not null,
  contact_id uuid,
  lead_id uuid,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null,
  held_until timestamptz,
  source_channel text not null,
  source_conversation_id uuid,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointments_time_order_check check (ends_at > starts_at),
  constraint appointments_status_check check (status in (
    'draft', 'held', 'confirmed', 'reschedule_requested', 'cancellation_requested',
    'cancelled', 'completed', 'no_show', 'expired', 'failed'
  )),
  constraint appointments_source_channel_check check (source_channel in (
    'website', 'email', 'whatsapp', 'phone'
  )),
  constraint appointments_business_id_id_unique unique (business_id, id),
  constraint appointments_location_fk
    foreign key (business_id, location_id)
    references public.locations (business_id, id)
    on delete restrict,
  constraint appointments_resource_fk
    foreign key (business_id, resource_id)
    references public.resources (business_id, id)
    on delete restrict,
  constraint appointments_service_fk
    foreign key (business_id, service_id)
    references public.services (business_id, id)
    on delete restrict,
  -- The core race-safety guarantee. Two rows for the SAME resource with
  -- OVERLAPPING time ranges cannot both be in an occupying status --
  -- enforced by Postgres itself, not by application-layer discipline.
  --
  -- Occupying statuses: held, confirmed, reschedule_requested,
  -- cancellation_requested. This is deliberately wider than the
  -- originally sketched (held, confirmed) -- verified against
  -- 04-BOOKING-STATE-MACHINE.md's own transition list:
  --   - reschedule_requested: the row's starts_at/ends_at still represent
  --     the CURRENT, still-valid original appointment time while a new
  --     time is being chosen ("the old time is released the moment the
  --     new hold succeeds", not before) -- must stay protected or the
  --     original slot could be double-booked mid-reschedule.
  --   - cancellation_requested: "visitor backs out" is a valid transition
  --     back to confirmed, meaning the appointment is still theirs and
  --     still real until the terminal cancelled write -- must stay
  --     protected for the same reason.
  -- draft and every terminal state (cancelled, completed, no_show,
  -- expired, failed) correctly do NOT occupy.
  constraint appointments_no_overlapping_bookings
    exclude using gist (
      resource_id with =,
      tstzrange(starts_at, ends_at) with &&
    )
    where (status in ('held', 'confirmed', 'reschedule_requested', 'cancellation_requested'))
);

comment on table public.appointments is
  'An instance of Service + Resource + Location + time range + Customer. No hard delete, ever -- every terminal state is a status, not a deletion. contact_id/lead_id/source_conversation_id are plain uuid columns with NO foreign key yet: contacts/leads/conversations do not exist in this repository as of T-005 (see the T-005 implementation report). location_id/resource_id/service_id are all composite-FK''d to (business_id, ...), which structurally guarantees an appointment can never combine a location, resource, and service owned by different businesses.';

comment on constraint appointments_no_overlapping_bookings on public.appointments is
  'The double-booking guarantee. Requires btree_gist. Raises SQLSTATE 23P01 (exclusion_violation) on conflict -- application code (Sprint B) must catch this and map it to a stable domain-level conflict result rather than exposing the raw Postgres error; see the T-005 implementation report for the exact intended mapping.';

create index appointments_business_id_resource_id_starts_idx
  on public.appointments (business_id, resource_id, starts_at);
create index appointments_business_id_status_idx
  on public.appointments (business_id, status);
create index appointments_contact_id_idx
  on public.appointments (contact_id);

alter table public.appointments enable row level security;

create trigger set_updated_at
  before update on public.appointments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Hold-expiry self-healing.
-- ---------------------------------------------------------------------
-- The exclusion constraint above only looks at `status`, not `held_until`
-- -- Postgres exclusion/index predicates cannot reference now() (not an
-- immutable function), so a held row past its held_until would otherwise
-- block a real new hold indefinitely if nothing ever touched it, with no
-- cron job required to exist for correctness (per this task's explicit
-- requirement). This trigger makes the guarantee self-healing: immediately
-- before any row is written into an occupying status, it first expires
-- any OTHER genuinely stale (held_until already passed) held row for that
-- same resource, in the SAME transaction, before the exclusion constraint
-- is evaluated for the incoming row. A held row whose held_until is still
-- in the future is left untouched -- this only clears truly expired holds,
-- it never weakens the guarantee for a live, still-valid hold.
--
-- SECURITY DEFINER + locked search_path: the actor inserting a new hold
-- (in Sprint B, potentially an anonymous website visitor via a scoped
-- path) should not need a direct UPDATE grant on appointments merely to
-- trigger this side effect of their own insert -- same pattern already
-- used for is_business_member/handle_new_user.
create or replace function public.expire_stale_holds_for_resource()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.appointments
  set status = 'expired', held_until = null
  where resource_id = new.resource_id
    and status = 'held'
    and held_until is not null
    and held_until < now()
    and id <> new.id;
  return new;
end;
$$;

comment on function public.expire_stale_holds_for_resource is
  'Before a row enters an occupying status, expires any OTHER stale (held_until < now()) held row for the same resource in the same transaction, so the exclusion constraint never blocks on a hold nobody is still waiting on -- correct with no cron job required. Only touches rows already past their own held_until; never affects a live hold.';

create trigger expire_stale_holds_before_occupying_write
  before insert or update of status, starts_at, ends_at, resource_id on public.appointments
  for each row
  when (new.status in ('held', 'confirmed', 'reschedule_requested', 'cancellation_requested'))
  execute function public.expire_stale_holds_for_resource();
