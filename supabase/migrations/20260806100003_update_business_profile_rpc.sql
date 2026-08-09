-- T-009: update_business_profile -- businesses has deliberately had no
-- UPDATE policy/grant since T-001 ("atomic/guarded writes need a future
-- SECURITY DEFINER RPC or scoped policy... leaving these closed now
-- prevents an unguarded direct write path from ever existing"). The public
-- booking page needs an owner/admin-editable description and logo_url
-- (added in this task's first migration) -- this is that RPC, restricted
-- to exactly those two columns, using the existing role-aware
-- is_business_member(uuid, text[], text[]) overload from T-005.

create or replace function public.update_business_profile(
  p_business_id uuid,
  p_description text default null,
  p_logo_url text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_business_member(p_business_id, array['active'], array['owner', 'admin']) then
    raise exception 'Not permitted to act on this business';
  end if;

  update public.businesses
  set description = p_description, logo_url = p_logo_url
  where id = p_business_id;
end;
$$;

comment on function public.update_business_profile is
  'The only write path for businesses.description/logo_url -- businesses itself has no table-level UPDATE grant (T-001), by design. Restricted to owner/admin.';

revoke execute on function public.update_business_profile(uuid, text, text) from public;
revoke execute on function public.update_business_profile(uuid, text, text) from anon;
grant execute on function public.update_business_profile(uuid, text, text) to authenticated;
