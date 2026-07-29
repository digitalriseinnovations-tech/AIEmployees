-- T-005: is_business_member role-aware overload
--
-- The existing public.is_business_member(uuid, text[]) (T-001) checks
-- active-ish membership only, with no role filter -- sufficient for read
-- policies so far. Appointment AI's configuration tables need a
-- "owner/admin only may write" policy, per
-- docs/implementation/08-SECURITY-AND-TENANCY.md's existing rule ("write
-- access to configuration... restricted to owner/admin"). Rather than
-- modify the existing 2-argument function (which every current RLS policy
-- already depends on), this adds a new 3-argument OVERLOAD -- Postgres
-- resolves by argument count/types, so this is purely additive and cannot
-- change the behavior of any existing call site.

create or replace function public.is_business_member(
  target_business_id uuid,
  allowed_statuses text[],
  allowed_roles text[]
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
      and bm.role = any (allowed_roles)
  );
$$;

comment on function public.is_business_member (uuid, text[], text[]) is
  'Role-aware overload of is_business_member(uuid, text[]). Checks whether the CURRENT authenticated caller (auth.uid()) has a membership with one of the given statuses AND one of the given roles in the given business. Never accepts a caller-supplied user id. SECURITY DEFINER with a locked search_path, same reasoning as the 2-argument version.';
