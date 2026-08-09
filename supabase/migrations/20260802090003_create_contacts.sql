-- T-008: minimal `contacts` table.
--
-- Not a new architectural concept -- this table was already fully
-- designed in docs/implementation/04-DATABASE-IMPLEMENTATION-PLAN.md
-- ("A person who has interacted with the business") and repeatedly noted
-- as a known, deferred gap (appointments.contact_id and
-- notification_jobs.recipient_contact_id have existed as unconstrained
-- uuid columns since T-005, explicitly flagged there as "no FK yet --
-- contacts does not exist in this repository"). Building it now is
-- implementing an already-approved piece, not inventing new
-- architecture -- the Clinic Workspace's manual booking flow genuinely
-- cannot capture "who is this patient" or distinguish new/existing
-- patients without somewhere real to store and search that.
--
-- Deliberately minimal: name, email, phone only. No consent_marketing,
-- no source_conversation tracking, no dedup-on-email trigger -- those
-- belong to Lead Generation AI's eventual work (per the original
-- MVP-EMPLOYEE-CONTRACTS.md design) and are not needed for a staff member
-- to search/create a patient record while booking.

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  email text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contacts_business_id_id_unique unique (business_id, id),
  constraint contacts_name_not_blank_check check (length(trim(name)) > 0)
);

comment on table public.contacts is
  'A person who has interacted with the business (a patient, in the Clinic Configuration). Minimal MVP shape -- name/email/phone only. No hard-delete policy decided yet (no code deletes a contact in this sprint).';

create index contacts_business_id_idx on public.contacts (business_id);
create index contacts_business_id_email_idx on public.contacts (business_id, email) where email is not null;
create index contacts_business_id_name_idx on public.contacts (business_id, name);

alter table public.contacts enable row level security;

create trigger set_updated_at
  before update on public.contacts
  for each row execute function public.set_updated_at();

-- RLS: matches the existing precedent for appointments/appointment_events
-- (booking-adjacent data is an operational concern, not configuration) --
-- any active member can read and create; no update/delete grant this
-- sprint (no UI edits a contact's info yet).
revoke all on public.contacts from anon, authenticated;

grant select on public.contacts to authenticated;

create policy "contacts_select_active_member"
  on public.contacts for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

grant insert on public.contacts to authenticated;

create policy "contacts_insert_active_member"
  on public.contacts for insert
  to authenticated
  with check (public.is_business_member(business_id, array['active']));

-- Now that contacts exists, close the two FK gaps flagged since T-005.
alter table public.appointments
  add constraint appointments_contact_fk
  foreign key (business_id, contact_id)
  references public.contacts (business_id, id)
  on delete set null;

alter table public.notification_jobs
  add constraint notification_jobs_contact_fk
  foreign key (business_id, recipient_contact_id)
  references public.contacts (business_id, id)
  on delete restrict;
