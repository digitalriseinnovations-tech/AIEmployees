-- T-001: functions and triggers
--
-- Every function used inside RLS (is_business_member) or that runs with
-- elevated privilege (handle_new_user) has search_path explicitly set to
-- `public, pg_temp` to prevent search-path hijacking, and never accepts a
-- caller-supplied user id where auth.uid() should be used instead.

-- ---------------------------------------------------------------------
-- updated_at trigger — generic, reused by all three tables.
-- SECURITY INVOKER (default): no elevated privilege needed, it only
-- mutates the row already being written by the calling statement.
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger set_updated_at
  before update on public.businesses
  for each row execute function public.set_updated_at();

create trigger set_updated_at
  before update on public.business_memberships
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- New-user profile creation — the ONLY path that creates a profiles row.
-- SECURITY DEFINER is required: the trigger fires on auth.users (a schema
-- the authenticating role doesn't otherwise have insert rights into
-- public.profiles for on someone else's behalf during signup), so it must
-- run with the definer's (elevated) privilege to insert into public.profiles.
-- search_path is locked to prevent search-path hijacking of a definer
-- function, per Postgres security best practice.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, full_name, avatar_url)
  values (
    new.id,
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'avatar_url'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Active-membership helper — the single source of truth RLS policies use
-- to check tenant access. SECURITY DEFINER + locked search_path for the
-- same reason as above, AND to avoid RLS-recursion risk: this function
-- reads business_memberships directly (bypassing that table's own RLS,
-- which is safe because the function itself only ever filters by
-- auth.uid() — it never accepts or trusts a caller-supplied user id).
-- ---------------------------------------------------------------------
create or replace function public.is_business_member(
  target_business_id uuid,
  allowed_statuses text[] default array['active']
)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = target_business_id
      and bm.user_id = auth.uid()
      and bm.status = any (allowed_statuses)
  );
$$;

comment on function public.is_business_member is
  'Checks whether the CURRENT authenticated caller (auth.uid()) has a membership with one of the given statuses in the given business. Never accepts a caller-supplied user id. SECURITY DEFINER with a locked search_path to avoid search-path hijacking and RLS recursion.';
