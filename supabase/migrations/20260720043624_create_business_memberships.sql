-- T-001: business_memberships
-- Links a user to a business with a role. role/status are checked text
-- columns rather than Postgres enum types deliberately, so new values
-- (e.g. a future role) can be added later with a simple constraint change
-- instead of an ALTER TYPE migration — this is the "role design must remain
-- extensible" requirement.

create table public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null,
  status text not null default 'invited',
  invited_by uuid references auth.users (id) on delete set null,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_memberships_role_check
    check (role in ('owner', 'admin', 'member')),
  constraint business_memberships_status_check
    check (status in ('invited', 'active', 'suspended', 'removed')),
  constraint business_memberships_unique_business_user
    unique (business_id, user_id)
);

comment on table public.business_memberships is
  'business_id/user_id both CASCADE: a membership has no meaning without either side. invited_by is SET NULL: the historical fact of who invited someone should not block or cascade-delete when the inviter''s account is later removed.';

create index business_memberships_business_id_idx
  on public.business_memberships (business_id);
create index business_memberships_user_id_idx
  on public.business_memberships (user_id);
create index business_memberships_status_idx
  on public.business_memberships (status);

alter table public.business_memberships enable row level security;
