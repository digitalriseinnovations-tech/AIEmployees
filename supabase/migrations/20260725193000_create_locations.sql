-- T-005: locations
-- A place or site the business operates from, with its own timezone. See
-- docs/appointment-ai/03-DATA-MODEL.md. MVP: the product surfaces exactly
-- one active location per business; the schema itself allows more (that
-- restriction lives in application/UI code, not here, so multi-location is
-- additive later, never a migration).
--
-- unique(business_id, id) exists solely so child tables (services,
-- resources) can declare a composite foreign key (business_id, location_id)
-- references locations(business_id, id) -- the standard Postgres pattern
-- that makes a cross-business reference structurally impossible: a child
-- row's location_id can only resolve to a locations row whose business_id
-- is EXACTLY the child's own business_id, not just any business's location.

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  timezone text not null,
  address text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint locations_business_id_id_unique unique (business_id, id)
);

comment on table public.locations is
  'A place or site the business operates from, with its own IANA timezone. No hard delete -- deactivate via is_active; a location referenced by any service/resource cannot be removed (see the RESTRICT foreign keys on services/resources).';

comment on column public.locations.timezone is
  'IANA timezone string (e.g. America/Toronto). Validated at the application layer -- Postgres has no native IANA-zone check.';

create index locations_business_id_idx on public.locations (business_id);

alter table public.locations enable row level security;

create trigger set_updated_at
  before update on public.locations
  for each row execute function public.set_updated_at();
