-- T-005: resources
-- The bookable unit whose time is reserved -- a person or asset. Kept
-- generic per docs/appointment-ai/02-CORE-ARCHITECTURE.md (never
-- "practitioner"): a clinic's Doctor, a salon's Stylist, and a restaurant's
-- Table are all resources; industry-specific labels are configuration, not
-- schema. Capacity > 1 is not modeled -- every resource is implicitly
-- capacity-1 (see docs/appointment-ai/02-CORE-ARCHITECTURE.md "known gap").

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  location_id uuid not null,
  name text not null,
  resource_type text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint resources_resource_type_check check (resource_type in ('person', 'asset')),
  constraint resources_business_id_id_unique unique (business_id, id),
  constraint resources_location_fk
    foreign key (business_id, location_id)
    references public.locations (business_id, id)
    on delete restrict
);

comment on table public.resources is
  'The bookable unit whose time is reserved. No hard delete -- deactivate via is_active. One location per resource for MVP (resource_type/location_id both required at insert). location_id is composite-FK''d so a resource can never reference another business''s location.';

create index resources_business_id_idx on public.resources (business_id);
create index resources_business_id_location_id_idx on public.resources (business_id, location_id);

alter table public.resources enable row level security;

create trigger set_updated_at
  before update on public.resources
  for each row execute function public.set_updated_at();
