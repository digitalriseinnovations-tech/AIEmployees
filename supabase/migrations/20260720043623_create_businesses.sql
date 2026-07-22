-- T-001: businesses
-- A tenant. Row insertion is intentionally NOT exposed to the authenticated
-- role in T-001 — creating a business must atomically also create its owner
-- membership, which requires a future SECURITY DEFINER RPC (T-005), not a
-- bare table insert. Test fixtures use the service-role client to set up
-- scenarios.

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null,
  status text not null default 'active',
  timezone text not null,
  country text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint businesses_status_check
    check (status in ('active', 'suspended', 'archived')),
  constraint businesses_slug_format_check
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

comment on table public.businesses is
  'A tenant. created_by is ON DELETE SET NULL (not CASCADE): a business must outlive its creator''s account if the creator later leaves or is deleted.';

comment on column public.businesses.slug is
  'Normalized (lowercase, hyphen-separated) unique identifier, validated by businesses_slug_format_check and enforced unique by businesses_slug_key.';

create unique index businesses_slug_key on public.businesses (slug);
create index businesses_status_idx on public.businesses (status);

alter table public.businesses enable row level security;
