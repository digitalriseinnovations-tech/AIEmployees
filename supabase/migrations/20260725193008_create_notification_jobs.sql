-- T-005: notification_jobs
-- Outbound, customer-facing transactional notifications about a specific
-- appointment (confirmation, reschedule notice, cancellation notice).
-- Deliberately separate from the platform's staff-facing `notifications`
-- table (not yet built) -- see docs/appointment-ai/03-DATA-MODEL.md.
--
-- T-005 SCOPE NOTE: this table is created as an outbox/future-delivery
-- record only. No delivery worker, no Resend integration, and no code that
-- sends anything exists in this sprint -- per this task's explicit
-- instruction. Rows can be inserted and their status columns exist, but
-- nothing yet transitions status away from 'pending'.
--
-- recipient_contact_id is a plain uuid column (no foreign key) for the
-- same reason as appointments.contact_id: the contacts table does not yet
-- exist in this repository. See the T-005 implementation report.

create table public.notification_jobs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  appointment_id uuid not null,
  notification_type text not null,
  channel text not null,
  recipient_contact_id uuid not null,
  status text not null default 'pending',
  attempt_count integer not null default 0,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notification_jobs_type_check check (notification_type in (
    'confirmation', 'reschedule', 'cancellation'
  )),
  constraint notification_jobs_channel_check check (channel in ('email')),
  constraint notification_jobs_status_check check (status in (
    'pending', 'sent', 'delivered', 'failed'
  )),
  constraint notification_jobs_attempt_count_nonnegative_check check (attempt_count >= 0),
  constraint notification_jobs_appointment_fk
    foreign key (business_id, appointment_id)
    references public.appointments (business_id, id)
    on delete cascade
);

comment on table public.notification_jobs is
  'Outbox/future-delivery record for outbound, customer-facing appointment notifications. T-005 creates the table only -- no delivery worker or provider integration exists yet (Sprint B). recipient_contact_id has no foreign key: contacts does not exist in this repository yet.';

create index notification_jobs_business_id_appointment_id_idx
  on public.notification_jobs (business_id, appointment_id);
create index notification_jobs_status_idx
  on public.notification_jobs (status);

alter table public.notification_jobs enable row level security;

create trigger set_updated_at
  before update on public.notification_jobs
  for each row execute function public.set_updated_at();
