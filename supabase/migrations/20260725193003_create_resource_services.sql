-- T-005: resource_services
-- Which resources can deliver which services -- a queryable many-to-many
-- join (not a jsonb list), since the availability engine's hot path needs
-- "given a service, which resources qualify" as a real query.
--
-- Both composite FKs anchor to THIS row's own business_id, so resource_id
-- and service_id are structurally guaranteed to belong to the same
-- business as each other (and as this row) -- a resource_services row can
-- never connect a resource and a service from different businesses.

create table public.resource_services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  resource_id uuid not null,
  service_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint resource_services_unique unique (resource_id, service_id),
  constraint resource_services_resource_fk
    foreign key (business_id, resource_id)
    references public.resources (business_id, id)
    on delete cascade,
  constraint resource_services_service_fk
    foreign key (business_id, service_id)
    references public.services (business_id, id)
    on delete cascade
);

comment on table public.resource_services is
  'Capability mapping: which resources can perform which services. Both foreign keys are composite on (business_id, ...), which structurally prevents a row from ever linking a resource and a service that belong to different businesses -- both must match this row''s own business_id.';

create index resource_services_business_id_service_id_idx
  on public.resource_services (business_id, service_id);
create index resource_services_resource_id_idx
  on public.resource_services (resource_id);

alter table public.resource_services enable row level security;

create trigger set_updated_at
  before update on public.resource_services
  for each row execute function public.set_updated_at();
