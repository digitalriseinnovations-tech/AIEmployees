-- T-012: update_business_settings -- businesses.timezone has had NO write
-- path at all since T-001 (it is only ever set once, at signup, from the
-- browser's detected timezone in create-business-form.tsx). That's the
-- root cause of a real reported bug: a clinic's timezone silently drifted
-- from its actual location.timezone (which IS editable, and IS what slot
-- generation actually uses) with no way to correct it. This RPC is the
-- first write path for businesses.name/timezone, mirroring
-- update_business_profile exactly (same is_business_member(uuid, text[],
-- text[]) role check, same "businesses has no table-level UPDATE grant"
-- invariant from T-001, same owner/admin restriction). Kept as a
-- separate function rather than extending update_business_profile so the
-- public-facing "description/logo" form and this internal "name/timezone"
-- settings form stay independent -- neither can accidentally clobber the
-- other's fields.

create or replace function public.update_business_settings(
  p_business_id uuid,
  p_name text,
  p_timezone text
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

  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'Business name is required';
  end if;

  if p_timezone is null or length(trim(p_timezone)) = 0 then
    raise exception 'Business timezone is required';
  end if;

  update public.businesses
  set name = trim(p_name), timezone = p_timezone
  where id = p_business_id;
end;
$$;

comment on function public.update_business_settings is
  'The only write path for businesses.name/timezone -- businesses itself has no table-level UPDATE grant (T-001), by design. Restricted to owner/admin. Full IANA-timezone validation happens application-side (lib/appointments/timezones.ts) before this is ever called; the checks here are a minimal not-null/not-empty backstop.';

revoke execute on function public.update_business_settings(uuid, text, text) from public;
revoke execute on function public.update_business_settings(uuid, text, text) from anon;
grant execute on function public.update_business_settings(uuid, text, text) to authenticated;
