-- T-001: profiles
-- One row per auth.users identity. Rows are created ONLY by the
-- handle_new_user() trigger defined in the functions/triggers migration —
-- there is deliberately no INSERT policy for the authenticated role, so a
-- client can never insert a profile under someone else's id.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  avatar_url text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'One row per auth.users identity. Created automatically by handle_new_user() on signup — never inserted directly by client code. id cascades from auth.users: a profile has no meaning without its user.';

alter table public.profiles enable row level security;
