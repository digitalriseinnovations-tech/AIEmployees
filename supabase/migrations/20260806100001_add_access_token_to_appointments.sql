-- T-009: appointments.access_token -- the secret a patient's "manage your
-- booking" link is built around, so they can reschedule or cancel a public
-- booking without an account or login (per this task's explicit
-- requirement: "secure reschedule link", "secure cancellation link").
--
-- Null for staff-created appointments (the Clinic Workspace manages those
-- directly through an authenticated session -- they never need a token).
-- Generated once, at hold time, only by the new public_hold_appointment_slot
-- RPC (see the next migration), and never regenerated or rotated -- the
-- same token authorizes both the reschedule and the cancel action for the
-- lifetime of that appointment, matching this task's "one secure link"
-- framing rather than inventing separate reschedule/cancel token types.
--
-- pgcrypto is required for gen_random_bytes(), used to generate the token
-- server-side in the next migration -- enabled defensively here in case it
-- is not already present (btree_gist is the only extension this repo has
-- explicitly enabled so far).

create extension if not exists pgcrypto with schema extensions;

alter table public.appointments
  add column access_token text;

comment on column public.appointments.access_token is
  'Opaque random token authorizing patient-initiated reschedule/cancel via a public link, with no login required. Set once at hold time by public_hold_appointment_slot; null for staff-created (Clinic Workspace) appointments, which are managed via an authenticated session instead.';

-- Partial unique index (not a table-level unique constraint) so the many
-- staff-created rows that leave this null are never compared against each
-- other -- NULL <> NULL in a unique constraint is already a non-issue in
-- Postgres, but a partial index also keeps the index itself smaller by
-- only covering the rows that actually have a token.
create unique index appointments_access_token_key
  on public.appointments (access_token)
  where access_token is not null;
