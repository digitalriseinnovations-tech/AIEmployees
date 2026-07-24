-- T-003: atomic business creation + minimal audit logging RPC.
--
-- Both functions are SECURITY DEFINER with a locked search_path, and both
-- derive the acting user ONLY from auth.uid() -- neither accepts a user
-- id, role, or membership id/status as a parameter. EXECUTE is revoked
-- from public/anon and granted only to authenticated, matching the
-- hardening pattern already applied to is_business_member() after the
-- T-001 review (built in from the start here, not retrofitted).

-- ---------------------------------------------------------------------
-- log_audit_event -- minimal, generic audit writer.
-- If a business_id is given, verifies the caller has SOME membership row
-- in that business first (any status) -- a safety net against a buggy or
-- compromised caller attributing an event to a business it has no
-- relationship to at all. This is not an access-control decision; it's a
-- sanity check on the audit trail's integrity.
-- ---------------------------------------------------------------------
create or replace function public.log_audit_event(
  p_event_type text,
  p_business_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if p_business_id is not null then
    if not exists (
      select 1
      from public.business_memberships bm
      where bm.business_id = p_business_id
        and bm.user_id = auth.uid()
    ) then
      raise exception 'Not permitted to log an event for this business';
    end if;
  end if;

  insert into public.audit_events (business_id, actor_user_id, event_type, metadata)
  values (p_business_id, auth.uid(), p_event_type, p_metadata)
  returning id into v_id;

  return v_id;
end;
$$;

comment on function public.log_audit_event is
  'Minimal generic audit writer. actor_user_id always comes from auth.uid(), never a parameter. Verifies the caller has some membership in p_business_id (any status) before logging against it, when a business_id is given.';

revoke execute on function public.log_audit_event(text, uuid, jsonb) from public;
revoke execute on function public.log_audit_event(text, uuid, jsonb) from anon;
grant execute on function public.log_audit_event(text, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- create_business_with_owner -- atomic first-business creation.
--
-- One function body = one transaction: businesses insert, then
-- business_memberships insert (role='owner', status='active' -- literal
-- constants, never parameters), then two audit_events rows, all together
-- or not at all. The slug is generated server-side from the name plus a
-- random suffix, guaranteed to satisfy businesses_slug_format_check
-- without needing a collision-retry loop.
-- ---------------------------------------------------------------------
create or replace function public.create_business_with_owner(
  p_name text,
  p_timezone text default 'UTC'
)
returns table (business_id uuid, membership_id uuid, slug text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_base_slug text;
  v_slug text;
  v_business_id uuid;
  v_membership_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'Business name is required';
  end if;

  v_base_slug := lower(regexp_replace(trim(p_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_base_slug := trim(both '-' from v_base_slug);
  if v_base_slug = '' then
    v_base_slug := 'business';
  end if;
  v_slug := v_base_slug || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);

  insert into public.businesses (name, slug, timezone, created_by)
  values (trim(p_name), v_slug, coalesce(p_timezone, 'UTC'), v_user_id)
  returning id into v_business_id;

  insert into public.business_memberships (business_id, user_id, role, status, joined_at)
  values (v_business_id, v_user_id, 'owner', 'active', now())
  returning id into v_membership_id;

  insert into public.audit_events (business_id, actor_user_id, event_type, metadata)
  values (v_business_id, v_user_id, 'business.created', jsonb_build_object('name', trim(p_name)));

  insert into public.audit_events (business_id, actor_user_id, event_type, metadata)
  values (
    v_business_id,
    v_user_id,
    'business_membership.created',
    jsonb_build_object('membership_id', v_membership_id, 'role', 'owner', 'status', 'active')
  );

  return query select v_business_id, v_membership_id, v_slug;
end;
$$;

comment on function public.create_business_with_owner is
  'Atomically creates a business and its owner membership (role=owner, status=active, both literal constants -- never parameters) in one transaction, plus two audit_events rows. The owner is derived only from auth.uid(); there is no user-id parameter. Slug is generated server-side, never accepted from the caller.';

revoke execute on function public.create_business_with_owner(text, text) from public;
revoke execute on function public.create_business_with_owner(text, text) from anon;
grant execute on function public.create_business_with_owner(text, text) to authenticated;
