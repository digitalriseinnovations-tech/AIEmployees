-- T-009: public booking RPCs -- the same state machine as
-- hold_appointment_slot / confirm_appointment_hold /
-- request_appointment_reschedule / cancel_appointment (T-006/T-008),
-- against the exact same appointments/appointment_events/notification_jobs
-- tables and the exact same appointments_no_overlapping_bookings exclusion
-- constraint -- NOT a second booking system. The only thing that differs
-- is the authorization gate: the staff RPCs require
-- is_business_member(business_id, ['active']), which is unconditionally
-- false for an unauthenticated patient (auth.uid() is null with no
-- session). A public patient is authorized differently:
--   - to hold/confirm: the target business must be bookable at all
--     (status = 'active') -- there is no "caller identity" to check yet.
--   - to reschedule/cancel an existing booking: the caller must present
--     the exact access_token minted for that appointment at hold time
--     (see the previous migration) -- this IS their identity, in place of
--     a login.
--
-- Each function is intentionally small and self-contained (mirroring this
-- codebase's existing convention of near-duplicate validation blocks
-- across hold/confirm/cancel/reschedule/complete/no_show, rather than a
-- shared helper) so the authorization difference from its staff
-- counterpart is fully visible in one place, not threaded through a
-- conditional shared function that both a trusted staff caller and an
-- anonymous patient would otherwise share.
--
-- None of these call public.log_audit_event(): that function requires the
-- caller to already hold SOME membership row in the target business
-- (auth.uid() based), which is never true for a public caller and would
-- abort the whole booking transaction. Instead each function writes
-- directly to audit_events (still SECURITY DEFINER, still bypasses its
-- default-deny RLS, still the same audit trail everything else lands in)
-- with actor_user_id = null, the same way appointment_events below uses
-- actor_type = 'visitor' with a null actor_id.
--
-- EXECUTE is granted to nobody except the implicit service_role privilege
-- -- these are only ever called from server-only Next.js code
-- (lib/appointments/public-booking.ts) using the service-role admin
-- client, never directly from the browser. This keeps the deliberate
-- "anon has zero grants anywhere" posture from T-005/T-006/T-007/T-008
-- fully intact: no new attack surface is added at the Postgres grant
-- level, and each function still independently re-validates
-- business-active-ness or the access token regardless of which role ends
-- up calling it, as defense in depth.

-- ---------------------------------------------------------------------
-- public_hold_appointment_slot
-- ---------------------------------------------------------------------
create or replace function public.public_hold_appointment_slot(
  p_business_id uuid,
  p_service_id uuid,
  p_resource_id uuid,
  p_starts_at timestamptz,
  p_hold_minutes integer default 5,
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
begin
  if p_patient_type is not null and p_patient_type not in ('new_patient', 'existing_patient') then
    raise exception 'Invalid patient_type';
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
  v_held_until := now() + make_interval(mins => p_hold_minutes);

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
  'Public-booking counterpart to hold_appointment_slot -- same table, same exclusion constraint, same conflict-as-data (never a raised exception) contract. Authorized by "the business is active" instead of business membership, since the caller has no session. Mints and returns the access_token this appointment''s manage-your-booking link is built around.';

revoke execute on function public.public_hold_appointment_slot(uuid, uuid, uuid, timestamptz, integer, uuid, text, text) from public;
revoke execute on function public.public_hold_appointment_slot(uuid, uuid, uuid, timestamptz, integer, uuid, text, text) from anon;
revoke execute on function public.public_hold_appointment_slot(uuid, uuid, uuid, timestamptz, integer, uuid, text, text) from authenticated;

-- ---------------------------------------------------------------------
-- public_confirm_appointment_hold
-- ---------------------------------------------------------------------
create or replace function public.public_confirm_appointment_hold(
  p_appointment_id uuid,
  p_access_token text,
  p_contact_name text,
  p_contact_email text,
  p_contact_phone text default null,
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
  if p_contact_email is null or btrim(p_contact_email) = '' then
    raise exception 'Patient email is required';
  end if;

  -- Dedup by email within the business, same as the staff manual-booking
  -- flow (lib/appointments/actions/manual-booking-internal.ts) -- a
  -- returning patient booking again gets the same contact row, not a
  -- second one. No contact search/list is ever exposed to the public
  -- caller: this is an exact, server-side, case-insensitive email match
  -- only, never a browsable list of other patients.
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
  set status = 'confirmed', contact_id = v_contact_id, held_until = null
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
  'Public-booking counterpart to confirm_appointment_hold. Authorized by access_token (minted at hold time) instead of business membership. Resolves the patient contact by exact email match within the business (creating one if none exists) rather than accepting a caller-supplied contact_id -- a public caller can never reference or enumerate another patient''s contact row.';

revoke execute on function public.public_confirm_appointment_hold(uuid, text, text, text, text, uuid) from public;
revoke execute on function public.public_confirm_appointment_hold(uuid, text, text, text, text, uuid) from anon;
revoke execute on function public.public_confirm_appointment_hold(uuid, text, text, text, text, uuid) from authenticated;

-- ---------------------------------------------------------------------
-- public_request_appointment_reschedule
-- ---------------------------------------------------------------------
create or replace function public.public_request_appointment_reschedule(
  p_appointment_id uuid,
  p_access_token text,
  p_new_starts_at timestamptz,
  p_correlation_id uuid default null
)
returns table (
  appointment_id uuid,
  starts_at timestamptz,
  ends_at timestamptz,
  conflict boolean,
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
  v_old_starts_at timestamptz;
  v_old_ends_at timestamptz;
  v_new_ends_at timestamptz;
  v_contact_id uuid;
begin
  select a.business_id, a.status, a.access_token, a.starts_at, a.ends_at, a.contact_id
    into v_business_id, v_status, v_token, v_old_starts_at, v_old_ends_at, v_contact_id
  from public.appointments a
  where a.id = p_appointment_id;

  if v_business_id is null then
    raise exception 'Appointment not found';
  end if;

  if v_token is null or p_access_token is null or p_access_token <> v_token then
    raise exception 'Invalid or missing access token';
  end if;

  if v_status <> 'confirmed' then
    raise exception 'Only a confirmed appointment can be rescheduled';
  end if;

  v_new_ends_at := p_new_starts_at + (v_old_ends_at - v_old_starts_at);

  update public.appointments
  set status = 'reschedule_requested'
  where id = p_appointment_id;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.reschedule_requested', 'visitor', null, v_correlation_id
  );

  begin
    update public.appointments
    set status = 'confirmed', starts_at = p_new_starts_at, ends_at = v_new_ends_at
    where id = p_appointment_id;
  exception when exclusion_violation then
    update public.appointments
    set status = 'confirmed'
    where id = p_appointment_id;

    return query select p_appointment_id, v_old_starts_at, v_old_ends_at, true, v_correlation_id;
    return;
  end;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id,
    previous_starts_at, previous_ends_at, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.rescheduled', 'visitor', null,
    v_old_starts_at, v_old_ends_at, v_correlation_id
  );

  insert into public.audit_events (business_id, actor_user_id, event_type, metadata)
  values (
    v_business_id, null, 'appointment.rescheduled',
    jsonb_build_object('appointment_id', p_appointment_id, 'correlation_id', v_correlation_id, 'source', 'public_booking')
  );

  if v_contact_id is not null then
    insert into public.notification_jobs (
      business_id, appointment_id, notification_type, channel, recipient_contact_id, correlation_id
    ) values (
      v_business_id, p_appointment_id, 'reschedule', 'email', v_contact_id, v_correlation_id
    );
  end if;

  return query select p_appointment_id, p_new_starts_at, v_new_ends_at, false, v_correlation_id;
end;
$$;

comment on function public.public_request_appointment_reschedule is
  'Public-booking counterpart to request_appointment_reschedule. Authorized by access_token instead of business membership; otherwise byte-for-byte the same two-UPDATE state transition and conflict handling.';

revoke execute on function public.public_request_appointment_reschedule(uuid, text, timestamptz, uuid) from public;
revoke execute on function public.public_request_appointment_reschedule(uuid, text, timestamptz, uuid) from anon;
revoke execute on function public.public_request_appointment_reschedule(uuid, text, timestamptz, uuid) from authenticated;

-- ---------------------------------------------------------------------
-- public_cancel_appointment_slot
-- ---------------------------------------------------------------------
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
  'Public-booking counterpart to cancel_appointment. Authorized by access_token instead of business membership; otherwise byte-for-byte the same two-UPDATE state transition.';

revoke execute on function public.public_cancel_appointment_slot(uuid, text, text, uuid) from public;
revoke execute on function public.public_cancel_appointment_slot(uuid, text, text, uuid) from anon;
revoke execute on function public.public_cancel_appointment_slot(uuid, text, text, uuid) from authenticated;

-- ---------------------------------------------------------------------
-- public_get_appointment_by_token -- read path for the manage-your-booking
-- page (app/book/[slug]/manage/[appointmentId]), which needs to show the
-- current appointment details before the patient chooses to reschedule or
-- cancel. Table-level SELECT on appointments has no anon/public grant at
-- all (by design, since it holds every patient's data business-wide) --
-- this is the single, narrow, token-gated read exposed for the public
-- flow, returning only the columns the manage page actually needs.
-- ---------------------------------------------------------------------
create or replace function public.public_get_appointment_by_token(
  p_appointment_id uuid,
  p_access_token text
)
returns table (
  appointment_id uuid,
  business_id uuid,
  status text,
  starts_at timestamptz,
  ends_at timestamptz,
  service_id uuid,
  resource_id uuid,
  patient_type text,
  notes text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token text;
begin
  select a.access_token into v_token from public.appointments a where a.id = p_appointment_id;

  if v_token is null or p_access_token is null or p_access_token <> v_token then
    return;
  end if;

  return query
    select a.id, a.business_id, a.status, a.starts_at, a.ends_at, a.service_id, a.resource_id, a.patient_type, a.notes
    from public.appointments a
    where a.id = p_appointment_id;
end;
$$;

comment on function public.public_get_appointment_by_token is
  'Token-gated read of a single appointment for the public manage-your-booking page. Returns zero rows (never an error) for a missing appointment or a wrong/absent token, so a wrong token can never be used to distinguish "does not exist" from "wrong token".';

revoke execute on function public.public_get_appointment_by_token(uuid, text) from public;
revoke execute on function public.public_get_appointment_by_token(uuid, text) from anon;
revoke execute on function public.public_get_appointment_by_token(uuid, text) from authenticated;
