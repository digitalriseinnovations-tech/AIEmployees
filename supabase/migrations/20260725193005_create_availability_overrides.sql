-- T-005: availability_overrides
-- A one-off exception to a resource's recurring schedule -- a block or an
-- extension. Unlike availability_rules, this is a specific date/time, not
-- recurring, so timestamptz (UTC) is correct here. MVP: manual, one-off
-- blocks only -- recurring exceptions (e.g. "closed every Christmas") are
-- deferred, per docs/appointment-ai/10-MVP-BACKLOG.md.

create table public.availability_overrides (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  resource_id uuid not null,
  override_type text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint availability_overrides_type_check check (override_type in ('blocked', 'extended')),
  constraint availability_overrides_time_order_check check (ends_at > starts_at),
  constraint availability_overrides_resource_fk
    foreign key (business_id, resource_id)
    references public.resources (business_id, id)
    on delete cascade
);

comment on table public.availability_overrides is
  'A one-off exception to a resource''s recurring schedule (a block or an extension). reason is staff-facing only. No hard-delete restriction -- forward-looking configuration.';

create index availability_overrides_business_id_resource_id_starts_idx
  on public.availability_overrides (business_id, resource_id, starts_at);

alter table public.availability_overrides enable row level security;

create trigger set_updated_at
  before update on public.availability_overrides
  for each row execute function public.set_updated_at();
