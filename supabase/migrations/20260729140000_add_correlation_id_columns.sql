-- T-006: correlation_id columns on appointment_events and notification_jobs.
--
-- Per this task's instruction, a correlation identifier should become the
-- common tracing thread across audit events, notification jobs, and (later)
-- email delivery and AI conversations. This is a small, additive,
-- backward-compatible column addition -- not a new table, not a new
-- architecture layer -- so it's implemented directly rather than only
-- documented as a future design.
--
-- Deliberately NOT added to `appointments` itself: an appointment's
-- identity is already its own id, and correlation_id identifies a
-- particular REQUEST/ATTEMPT (which may not even result in a booking, e.g.
-- a conflicted hold attempt), not the resulting resource. appointment_events
-- already captures one row per attempt/transition, which is the correct
-- place for it. `audit_events` needs no column change at all: its existing
-- `metadata jsonb` field is where correlation_id is recorded for that table
-- (see the booking RPCs migration), avoiding a schema change to a
-- T-003 table for a value that flexible metadata already accommodates.
--
-- Nullable: not every future writer of these tables (if any are added
-- later, e.g. by a different employee) is required to supply one.

alter table public.appointment_events
  add column correlation_id uuid;

alter table public.notification_jobs
  add column correlation_id uuid;

comment on column public.appointment_events.correlation_id is
  'Tracing identifier shared across the audit_events row, notification_jobs row, and (later) email delivery/AI conversation records produced by the same booking operation. Generated server-side by the booking RPC if the caller does not supply one.';

comment on column public.notification_jobs.correlation_id is
  'Same tracing identifier as the appointment_events row(s) produced by the same booking operation that created this notification job.';

create index appointment_events_correlation_id_idx
  on public.appointment_events (correlation_id)
  where correlation_id is not null;

create index notification_jobs_correlation_id_idx
  on public.notification_jobs (correlation_id)
  where correlation_id is not null;
