-- T-010 follow-up fix: upsertResourceInternal validates that a submitted
-- linkedUserId belongs to an active member of the caller's own business
-- (lib/appointments/actions/resources-internal.ts) -- but that check ran
-- as a plain table query on the CALLER's own client, and
-- business_memberships_select_own (T-001) only lets a user read their OWN
-- membership row, never a teammate's. The check therefore silently found
-- nothing for any teammate other than the caller and always rejected the
-- link. Fixed the same way list_business_members_for_linking (T-010)
-- already solved the identical problem for the picker itself: a narrow,
-- role-gated SECURITY DEFINER RPC instead of widening RLS.

create or replace function public.is_active_business_member(
  p_business_id uuid,
  p_user_id uuid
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
    where bm.business_id = p_business_id
      and bm.user_id = p_user_id
      and bm.status = 'active'
  )
  and public.is_business_member(p_business_id, array['active'], array['owner', 'admin']);
$$;

comment on function public.is_active_business_member is
  'Whether p_user_id is an active member of p_business_id, for validating a resource-linking submission (upsertResourceInternal, T-010). Restricted to callers who are themselves an active owner/admin of the same business -- business_memberships has no cross-member read grant otherwise (business_memberships_select_own, T-001).';

revoke execute on function public.is_active_business_member(uuid, uuid) from public;
revoke execute on function public.is_active_business_member(uuid, uuid) from anon;
grant execute on function public.is_active_business_member(uuid, uuid) to authenticated;
