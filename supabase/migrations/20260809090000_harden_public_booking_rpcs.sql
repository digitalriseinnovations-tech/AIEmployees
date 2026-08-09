-- T-009.1 security review: two concrete defects found in the public
-- booking RPCs, fixed here.
--
-- 1) p_hold_minutes on public_hold_appointment_slot was a caller-supplied
--    parameter with only a default, not a bound. A crafted call to the
--    Server Action (Next.js Server Actions are POST endpoints reachable
--    directly, not only through the rendered UI -- TypeScript parameter
--    types are a compile-time contract, not a runtime one) could hold a
--    resource/time indefinitely, a real "slot-hold exhaustion" abuse
--    vector. Fixed by removing the parameter entirely -- the hold
--    duration is now a fixed, non-configurable 5 minutes, hardcoded in
--    the function body. There is no legitimate reason a public patient's
--    hold duration should ever vary by request.
--
-- 2) p_contact_name/p_contact_email/p_contact_phone/p_notes/p_reason were
--    unconstrained `text` (Postgres text has no implicit length limit) --
--    a crafted call could submit arbitrarily large strings, a cheap
--    storage/performance abuse vector with no legitimate use case. Fixed
--    with reasonable server-side length caps directly in the RPCs, plus a
--    minimal (non-strict) email-shape check on p_contact_email -- this is
--    not full RFC 5322 validation, only enough to reject obviously
--    malformed input before it reaches a real send attempt.
--
-- Same "drop function, create or replace" requirement as every prior
-- parameter-shape change in this repo (Postgres treats a changed arg list
-- as a new overload, not a replacement).

drop function if exists public.public_hold_appointment_slot(uuid, uuid, uuid, timestamptz, integer, uuid, text, text);

create or replace function public.public_hold_appointment_slot(
  p_business_id uuid,
  p_service_id uuid,
  p_resource_id uuid,
  p_starts_at timestamptz,
  p_correlation_id uuid default null,
  p_patient_type text default null,
  p_notes text default null
)
returns table (
  appointment_id uuid,
  held_until timestamptz,
  conflict boolean,
  correlation_id uuid,
  access_token text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_correlation_id uuid := coalesce(p_correlation_id, gen_random_uuid());
  v_location_id uuid;
  v_duration_minutes integer;
  v_ends_at timestamptz;
  v_held_until timestamptz;
  v_appointment_id uuid;
  v_access_token text := encode(extensions.gen_random_bytes(24), 'hex');
  -- Fixed, non-configurable hold window for the public flow -- see
  -- migration header. Unrelated to the staff-facing hold_appointment_slot,
  -- which keeps its own caller-supplied p_hold_minutes (a trusted,
  -- authenticated business member, a different threat model).
  c_hold_minutes constant integer := 5;
begin
  if p_patient_type is not null and p_patient_type not in ('new_patient', 'existing_patient') then
    raise exception 'Invalid patient_type';
  end if;

  if p_notes is not null and length(p_notes) > 1000 then
    raise exception 'Notes must be 1000 characters or fewer';
  end if;

  if not exists (
    select 1 from public.businesses b where b.id = p_business_id and b.status = 'active'
  ) then
    raise exception 'Unknown or inactive clinic';
  end if;

  select s.duration_minutes, s.location_id into v_duration_minutes, v_location_id
  from public.services s
  where s.id = p_service_id and s.business_id = p_business_id and s.is_active;

  if v_duration_minutes is null then
    raise exception 'Unknown or inactive service';
  end if;

  if not exists (
    select 1 from public.resources r
    where r.id = p_resource_id and r.business_id = p_business_id and r.is_active
  ) then
    raise exception 'Unknown or inactive resource';
  end if;

  if not exists (
    select 1 from public.resource_services rs
    where rs.resource_id = p_resource_id
      and rs.service_id = p_service_id
      and rs.business_id = p_business_id
  ) then
    raise exception 'This resource does not offer the requested service';
  end if;

  v_ends_at := p_starts_at + make_interval(mins => v_duration_minutes);
  v_held_until := now() + make_interval(mins => c_hold_minutes);

  begin
    insert into public.appointments (
      business_id, location_id, resource_id, service_id,
      starts_at, ends_at, status, held_until, source_channel, patient_type, notes,
      access_token
    ) values (
      p_business_id, v_location_id, p_resource_id, p_service_id,
      p_starts_at, v_ends_at, 'held', v_held_until, 'website', p_patient_type, p_notes,
      v_access_token
    )
    returning id into v_appointment_id;
  exception when exclusion_violation then
    return query select null::uuid, null::timestamptz, true, v_correlation_id, null::text;
    return;
  end;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, correlation_id
  ) values (
    p_business_id, v_appointment_id, 'appointment.held', 'visitor', null, v_correlation_id
  );

  insert into public.audit_events (business_id, actor_user_id, event_type, metadata)
  values (
    p_business_id, null, 'appointment.held',
    jsonb_build_object('appointment_id', v_appointment_id, 'correlation_id', v_correlation_id, 'source', 'public_booking')
  );

  return query select v_appointment_id, v_held_until, false, v_correlation_id, v_access_token;
end;
$$;

comment on function public.public_hold_appointment_slot is
  'Public-booking counterpart to hold_appointment_slot -- same table, same exclusion constraint, same conflict-as-data (never a raised exception) contract. Authorized by "the business is active" instead of business membership, since the caller has no session. Hold duration is a fixed 5 minutes, not caller-configurable (T-009.1 security fix). Mints and returns the access_token this appointment''s manage-your-booking link is built around.';

revoke execute on function public.public_hold_appointment_slot(uuid, uuid, uuid, timestamptz, uuid, text, text) from public;
revoke execute on function public.public_hold_appointment_slot(uuid, uuid, uuid, timestamptz, uuid, text, text) from anon;
revoke execute on function public.public_hold_appointment_slot(uuid, uuid, uuid, timestamptz, uuid, text, text) from authenticated;

-- ---------------------------------------------------------------------
-- public_confirm_appointment_hold: add length caps + a minimal email-shape check.
-- ---------------------------------------------------------------------
drop function if exists public.public_confirm_appointment_hold(uuid, text, text, text, text, text, uuid);

create or replace function public.public_confirm_appointment_hold(
  p_appointment_id uuid,
  p_access_token text,
  p_contact_name text,
  p_contact_email text,
  p_contact_phone text default null,
  p_notes text default null,
  p_correlation_id uuid default null
)
returns table (
  appointment_id uuid,
  status text,
  correlation_id uuid,
  contact_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_correlation_id uuid := coalesce(p_correlation_id, gen_random_uuid());
  v_business_id uuid;
  v_status text;
  v_held_until timestamptz;
  v_token text;
  v_contact_id uuid;
begin
  select a.business_id, a.status, a.held_until, a.access_token
    into v_business_id, v_status, v_held_until, v_token
  from public.appointments a
  where a.id = p_appointment_id;

  if v_business_id is null then
    raise exception 'Appointment not found';
  end if;

  if v_token is null or p_access_token is null or p_access_token <> v_token then
    raise exception 'Invalid or missing access token';
  end if;

  if v_status <> 'held' or v_held_until is null or v_held_until < now() then
    raise exception 'Appointment is not an active hold';
  end if;

  if p_contact_name is null or btrim(p_contact_name) = '' then
    raise exception 'Patient name is required';
  end if;
  if length(p_contact_name) > 200 then
    raise exception 'Patient name must be 200 characters or fewer';
  end if;

  if p_contact_email is null or btrim(p_contact_email) = '' then
    raise exception 'Patient email is required';
  end if;
  if length(p_contact_email) > 320 then
    raise exception 'Patient email must be 320 characters or fewer';
  end if;
  -- Minimal shape check, not full RFC 5322 validation -- just enough to
  -- reject obviously-malformed input before a real send attempt.
  if p_contact_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Patient email is not a valid email address';
  end if;

  if p_contact_phone is not null and length(p_contact_phone) > 50 then
    raise exception 'Patient phone must be 50 characters or fewer';
  end if;
  if p_notes is not null and length(p_notes) > 1000 then
    raise exception 'Notes must be 1000 characters or fewer';
  end if;

  select c.id into v_contact_id
  from public.contacts c
  where c.business_id = v_business_id and lower(c.email) = lower(p_contact_email)
  limit 1;

  if v_contact_id is null then
    insert into public.contacts (business_id, name, email, phone)
    values (v_business_id, btrim(p_contact_name), btrim(p_contact_email), nullif(btrim(coalesce(p_contact_phone, '')), ''))
    returning id into v_contact_id;
  end if;

  update public.appointments
  set status = 'confirmed',
      contact_id = v_contact_id,
      held_until = null,
      notes = coalesce(nullif(btrim(p_notes), ''), notes)
  where id = p_appointment_id;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.confirmed', 'visitor', null, v_correlation_id
  );

  insert into public.audit_events (business_id, actor_user_id, event_type, metadata)
  values (
    v_business_id, null, 'appointment.confirmed',
    jsonb_build_object('appointment_id', p_appointment_id, 'correlation_id', v_correlation_id, 'source', 'public_booking')
  );

  insert into public.notification_jobs (
    business_id, appointment_id, notification_type, channel, recipient_contact_id, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'confirmation', 'email', v_contact_id, v_correlation_id
  );

  return query select p_appointment_id, 'confirmed'::text, v_correlation_id, v_contact_id;
end;
$$;

comment on function public.public_confirm_appointment_hold is
  'Public-booking counterpart to confirm_appointment_hold. Authorized by access_token (minted at hold time) instead of business membership. Resolves the patient contact by exact email match within the business (creating one if none exists). Length-caps every free-text input and requires a minimally-shaped email address (T-009.1 security fix).';

revoke execute on function public.public_confirm_appointment_hold(uuid, text, text, text, text, text, uuid) from public;
revoke execute on function public.public_confirm_appointment_hold(uuid, text, text, text, text, text, uuid) from anon;
revoke execute on function public.public_confirm_appointment_hold(uuid, text, text, text, text, text, uuid) from authenticated;

-- ---------------------------------------------------------------------
-- public_cancel_appointment_slot: add a length cap on the reason.
-- ---------------------------------------------------------------------
drop function if exists public.public_cancel_appointment_slot(uuid, text, text, uuid);

create or replace function public.public_cancel_appointment_slot(
  p_appointment_id uuid,
  p_access_token text,
  p_reason text default null,
  p_correlation_id uuid default null
)
returns table (
  appointment_id uuid,
  status text,
  correlation_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_correlation_id uuid := coalesce(p_correlation_id, gen_random_uuid());
  v_business_id uuid;
  v_status text;
  v_token text;
  v_contact_id uuid;
begin
  select a.business_id, a.status, a.access_token, a.contact_id
    into v_business_id, v_status, v_token, v_contact_id
  from public.appointments a
  where a.id = p_appointment_id;

  if v_business_id is null then
    raise exception 'Appointment not found';
  end if;

  if v_token is null or p_access_token is null or p_access_token <> v_token then
    raise exception 'Invalid or missing access token';
  end if;

  if v_status <> 'confirmed' then
    raise exception 'Only a confirmed appointment can be cancelled';
  end if;

  if p_reason is not null and length(p_reason) > 1000 then
    raise exception 'Reason must be 1000 characters or fewer';
  end if;

  update public.appointments
  set status = 'cancellation_requested'
  where id = p_appointment_id;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, reason, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.cancellation_requested', 'visitor', null, p_reason, v_correlation_id
  );

  update public.appointments
  set status = 'cancelled', held_until = null
  where id = p_appointment_id;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, reason, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.cancelled', 'visitor', null, p_reason, v_correlation_id
  );

  insert into public.audit_events (business_id, actor_user_id, event_type, metadata)
  values (
    v_business_id, null, 'appointment.cancelled',
    jsonb_build_object('appointment_id', p_appointment_id, 'correlation_id', v_correlation_id, 'source', 'public_booking')
  );

  if v_contact_id is not null then
    insert into public.notification_jobs (
      business_id, appointment_id, notification_type, channel, recipient_contact_id, correlation_id
    ) values (
      v_business_id, p_appointment_id, 'cancellation', 'email', v_contact_id, v_correlation_id
    );
  end if;

  return query select p_appointment_id, 'cancelled'::text, v_correlation_id;
end;
$$;

comment on function public.public_cancel_appointment_slot is
  'Public-booking counterpart to cancel_appointment. Authorized by access_token instead of business membership; otherwise byte-for-byte the same two-UPDATE state transition. Reason is length-capped (T-009.1 security fix).';

revoke execute on function public.public_cancel_appointment_slot(uuid, text, text, uuid) from public;
revoke execute on function public.public_cancel_appointment_slot(uuid, text, text, uuid) from anon;
revoke execute on function public.public_cancel_appointment_slot(uuid, text, text, uuid) from authenticated;
