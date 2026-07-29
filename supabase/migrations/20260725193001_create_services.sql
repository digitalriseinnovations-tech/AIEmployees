-- T-005: services
-- A bookable offering with a duration. See docs/appointment-ai/03-DATA-MODEL.md.
-- Price is deliberately NOT a column -- no payments in MVP scope
-- (docs/appointment-ai/10-MVP-BACKLOG.md deferrals); adding it later is
-- additive, not a redesign.

create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  location_id uuid not null,
  name text not null,
  description text,
  duration_minutes integer not null,
  buffer_before_minutes integer not null default 0,
  buffer_after_minutes integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint services_duration_positive_check check (duration_minutes > 0),
  constraint services_buffer_before_nonnegative_check check (buffer_before_minutes >= 0),
  constraint services_buffer_after_nonnegative_check check (buffer_after_minutes >= 0),
  constraint services_business_id_id_unique unique (business_id, id),
  -- Composite FK: location_id must belong to a locations row with the SAME
  -- business_id as this service -- a service cannot reference another
  -- business's location, structurally, not by convention.
  constraint services_location_fk
    foreign key (business_id, location_id)
    references public.locations (business_id, id)
    on delete restrict
);

comment on table public.services is
  'A bookable offering with a duration. No hard delete -- deactivate via is_active. location_id is composite-FK''d to (business_id, location_id) so a service can never reference another business''s location.';

create index services_business_id_idx on public.services (business_id);
create index services_business_id_location_id_idx on public.services (business_id, location_id);

alter table public.services enable row level security;

create trigger set_updated_at
  before update on public.services
  for each row execute function public.set_updated_at();
