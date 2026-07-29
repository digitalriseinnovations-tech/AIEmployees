-- T-005: availability_rules
-- A resource's recurring weekly schedule. start_time/end_time are stored as
-- LOCAL time (no zone), interpreted against the resource's location
-- timezone at slot-generation time -- never pre-converted to UTC and
-- stored that way, because a recurring "9am-5pm every Monday" rule must be
-- reinterpreted through DST transitions each week (its UTC offset changes
-- twice a year). See docs/appointment-ai/05-AVAILABILITY-ENGINE.md.

create table public.availability_rules (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  resource_id uuid not null,
  day_of_week smallint not null,
  start_time time not null,
  end_time time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint availability_rules_day_of_week_check check (day_of_week between 0 and 6),
  constraint availability_rules_time_order_check check (end_time > start_time),
  constraint availability_rules_unique
    unique (resource_id, day_of_week, start_time, end_time),
  constraint availability_rules_resource_fk
    foreign key (business_id, resource_id)
    references public.resources (business_id, id)
    on delete cascade
);

comment on table public.availability_rules is
  'A resource''s recurring weekly schedule. day_of_week: 0=Sunday..6=Saturday. Overlapping-but-distinct rows on the same day are allowed (e.g. a split shift). No hard-delete restriction -- forward-looking configuration, not a historical record; deleting a rule does not retroactively alter already-confirmed appointments.';

create index availability_rules_business_id_resource_id_day_idx
  on public.availability_rules (business_id, resource_id, day_of_week);

alter table public.availability_rules enable row level security;

create trigger set_updated_at
  before update on public.availability_rules
  for each row execute function public.set_updated_at();
