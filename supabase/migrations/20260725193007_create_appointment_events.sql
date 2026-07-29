-- T-005: appointment_events
-- The append-only lifecycle timeline of one appointment -- distinct from
-- workflow_events (the AI's decision process, not yet built) and
-- automation_runs (external actions executed, not yet built). This table
-- records the appointment's own history regardless of whether a human or
-- the AI caused the change. See docs/appointment-ai/03-DATA-MODEL.md.
--
-- actor_id is loosely polymorphic (no hard foreign key), same pattern as
-- audit_logs.actor_id in docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md
-- -- the actor may be a visitor, a staff user, an employee assignment, or
-- the system, and none of those tables are uniformly referenceable from
-- one column.

create table public.appointment_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  appointment_id uuid not null,
  event_type text not null,
  actor_type text not null,
  actor_id uuid,
  previous_starts_at timestamptz,
  previous_ends_at timestamptz,
  reason text,
  created_at timestamptz not null default now(),
  constraint appointment_events_event_type_check check (event_type in (
    'appointment.held', 'appointment.confirmed',
    'appointment.reschedule_requested', 'appointment.rescheduled',
    'appointment.cancellation_requested', 'appointment.cancelled',
    'appointment.completed', 'appointment.no_show',
    'appointment.expired', 'appointment.failed'
  )),
  constraint appointment_events_actor_type_check check (actor_type in (
    'visitor', 'staff_user', 'employee_assignment', 'system'
  )),
  constraint appointment_events_appointment_fk
    foreign key (business_id, appointment_id)
    references public.appointments (business_id, id)
    on delete cascade
);

comment on table public.appointment_events is
  'Append-only lifecycle timeline of one appointment. No update or delete path in the application layer -- same immutability rule as audit_logs. appointment_id is composite-FK''d so an event can never be attached to another business''s appointment.';

create index appointment_events_business_id_appointment_id_created_idx
  on public.appointment_events (business_id, appointment_id, created_at);

alter table public.appointment_events enable row level security;
