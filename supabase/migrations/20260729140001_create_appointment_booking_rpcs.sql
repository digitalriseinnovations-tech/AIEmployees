-- T-006: booking engine RPCs -- hold, confirm, reschedule, cancel.
--
-- All four are SECURITY DEFINER with a locked search_path, derive the
-- acting user only from auth.uid(), and require an ACTIVE membership of
-- ANY role (not owner/admin) in the target business -- booking is an
-- operational action, not configuration, per
-- docs/implementation/08-SECURITY-AND-TENANCY.md's existing read/write
-- distinction. EXECUTE is granted to `authenticated` only, in this same
-- migration (built in from the start, matching the T-003 precedent, not
-- retrofitted like is_business_member originally was).
--
-- Every function accepts an optional p_correlation_id; if the caller does
-- not supply one, a fresh one is generated and returned so a caller that
-- only wants to start a trace doesn't need to pre-generate a uuid itself.
--
-- contact_id remains a caller-supplied opaque uuid throughout (no FK, no
-- matching/creation logic) -- an already-approved T-005 deviation, not a
-- new one: the `contacts` table does not exist in this repository yet.

-- ---------------------------------------------------------------------
-- hold_appointment_slot
-- ---------------------------------------------------------------------
create or replace function public.hold_appointment_slot(
  p_business_id uuid,
  p_service_id uuid,
  p_resource_id uuid,
  p_starts_at timestamptz,
  p_source_channel text default 'website',
  p_hold_minutes integer default 2,
  p_correlation_id uuid default null
)
returns table (
  appointment_id uuid,
  held_until timestamptz,
  conflict boolean,
  correlation_id uuid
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
begin
  if not public.is_business_member(p_business_id, array['active']) then
    raise exception 'Not permitted to act on this business';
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
      starts_at, ends_at, status, held_until, source_channel
    ) values (
      p_business_id, v_location_id, p_resource_id, p_service_id,
      p_starts_at, v_ends_at, 'held', v_held_until, p_source_channel
    )
    returning id into v_appointment_id;
  exception when exclusion_violation then
    return query select null::uuid, null::timestamptz, true, v_correlation_id;
    return;
  end;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, correlation_id
  ) values (
    p_business_id, v_appointment_id, 'appointment.held', 'staff_user', auth.uid(), v_correlation_id
  );

  perform public.log_audit_event(
    'appointment.held',
    p_business_id,
    jsonb_build_object('appointment_id', v_appointment_id, 'correlation_id', v_correlation_id)
  );

  return query select v_appointment_id, v_held_until, false, v_correlation_id;
end;
$$;

comment on function public.hold_appointment_slot is
  'Atomically holds a slot for a resource/service, protected by the appointments_no_overlapping_bookings exclusion constraint. A conflict is returned as conflict=true (a normal, expected outcome), never a raised exception -- only genuinely invalid input (unknown service/resource, resource does not offer the service) raises.';

revoke execute on function public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid) from public;
revoke execute on function public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid) from anon;
grant execute on function public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- confirm_appointment_hold
-- ---------------------------------------------------------------------
create or replace function public.confirm_appointment_hold(
  p_appointment_id uuid,
  p_contact_id uuid,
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
  v_held_until timestamptz;
begin
  select a.business_id, a.status, a.held_until
    into v_business_id, v_status, v_held_until
  from public.appointments a
  where a.id = p_appointment_id;

  if v_business_id is null then
    raise exception 'Appointment not found';
  end if;

  if not public.is_business_member(v_business_id, array['active']) then
    raise exception 'Not permitted to act on this business';
  end if;

  if v_status <> 'held' or v_held_until is null or v_held_until < now() then
    raise exception 'Appointment is not an active hold';
  end if;

  update public.appointments
  set status = 'confirmed', contact_id = p_contact_id, held_until = null
  where id = p_appointment_id;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.confirmed', 'staff_user', auth.uid(), v_correlation_id
  );

  perform public.log_audit_event(
    'appointment.confirmed',
    v_business_id,
    jsonb_build_object('appointment_id', p_appointment_id, 'correlation_id', v_correlation_id)
  );

  insert into public.notification_jobs (
    business_id, appointment_id, notification_type, channel, recipient_contact_id, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'confirmation', 'email', p_contact_id, v_correlation_id
  );

  return query select p_appointment_id, 'confirmed'::text, v_correlation_id;
end;
$$;

comment on function public.confirm_appointment_hold is
  'Confirms an active (non-expired) held appointment, attaching a caller-supplied contact_id. Creates a pending confirmation notification_jobs row -- outbox record only, nothing sends it (see notification_jobs table comment).';

revoke execute on function public.confirm_appointment_hold(uuid, uuid, uuid) from public;
revoke execute on function public.confirm_appointment_hold(uuid, uuid, uuid) from anon;
grant execute on function public.confirm_appointment_hold(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- request_appointment_reschedule
-- ---------------------------------------------------------------------
create or replace function public.request_appointment_reschedule(
  p_appointment_id uuid,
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
  v_old_starts_at timestamptz;
  v_old_ends_at timestamptz;
  v_new_ends_at timestamptz;
  v_contact_id uuid;
begin
  select a.business_id, a.status, a.starts_at, a.ends_at, a.contact_id
    into v_business_id, v_status, v_old_starts_at, v_old_ends_at, v_contact_id
  from public.appointments a
  where a.id = p_appointment_id;

  if v_business_id is null then
    raise exception 'Appointment not found';
  end if;

  if not public.is_business_member(v_business_id, array['active']) then
    raise exception 'Not permitted to act on this business';
  end if;

  if v_status <> 'confirmed' then
    raise exception 'Only a confirmed appointment can be rescheduled';
  end if;

  -- Uses the ORIGINAL booked duration (ends_at - starts_at), not a fresh
  -- services.duration_minutes lookup, so a service's duration changing
  -- after booking never silently alters an existing appointment's length.
  v_new_ends_at := p_new_starts_at + (v_old_ends_at - v_old_starts_at);

  update public.appointments
  set status = 'reschedule_requested'
  where id = p_appointment_id;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.reschedule_requested', 'staff_user', auth.uid(), v_correlation_id
  );

  begin
    update public.appointments
    set status = 'confirmed', starts_at = p_new_starts_at, ends_at = v_new_ends_at
    where id = p_appointment_id;
  exception when exclusion_violation then
    -- The failed UPDATE above rolled back entirely (times unchanged); only
    -- the status needs reverting from reschedule_requested back to
    -- confirmed. The original booking is left exactly as it was.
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
    v_business_id, p_appointment_id, 'appointment.rescheduled', 'staff_user', auth.uid(),
    v_old_starts_at, v_old_ends_at, v_correlation_id
  );

  perform public.log_audit_event(
    'appointment.rescheduled',
    v_business_id,
    jsonb_build_object('appointment_id', p_appointment_id, 'correlation_id', v_correlation_id)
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

comment on function public.request_appointment_reschedule is
  'Atomically moves a confirmed appointment to a new time: two sequential UPDATEs in one transaction (reschedule_requested, then confirmed at the new time) so the full appointment_events trail docs/appointment-ai/04-BOOKING-STATE-MACHINE.md specifies is produced, even though nothing outside this transaction ever observes the intermediate state. A conflict on the second UPDATE reverts cleanly -- the original booking is left untouched, conflict=true is returned.';

revoke execute on function public.request_appointment_reschedule(uuid, timestamptz, uuid) from public;
revoke execute on function public.request_appointment_reschedule(uuid, timestamptz, uuid) from anon;
grant execute on function public.request_appointment_reschedule(uuid, timestamptz, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- cancel_appointment
-- ---------------------------------------------------------------------
create or replace function public.cancel_appointment(
  p_appointment_id uuid,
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
  v_contact_id uuid;
begin
  select a.business_id, a.status, a.contact_id
    into v_business_id, v_status, v_contact_id
  from public.appointments a
  where a.id = p_appointment_id;

  if v_business_id is null then
    raise exception 'Appointment not found';
  end if;

  if not public.is_business_member(v_business_id, array['active']) then
    raise exception 'Not permitted to act on this business';
  end if;

  -- Matches the approved state machine's ONLY documented incoming edge to
  -- cancellation_requested (confirmed -> cancellation_requested). A held
  -- (not yet confirmed) slot is left to expire naturally rather than
  -- given an undocumented cancel transition.
  if v_status <> 'confirmed' then
    raise exception 'Only a confirmed appointment can be cancelled';
  end if;

  update public.appointments
  set status = 'cancellation_requested'
  where id = p_appointment_id;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, reason, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.cancellation_requested', 'staff_user', auth.uid(), p_reason, v_correlation_id
  );

  update public.appointments
  set status = 'cancelled', held_until = null
  where id = p_appointment_id;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, reason, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.cancelled', 'staff_user', auth.uid(), p_reason, v_correlation_id
  );

  perform public.log_audit_event(
    'appointment.cancelled',
    v_business_id,
    jsonb_build_object('appointment_id', p_appointment_id, 'correlation_id', v_correlation_id)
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

comment on function public.cancel_appointment is
  'Cancels a confirmed appointment: two sequential UPDATEs (cancellation_requested, then cancelled) in one transaction, matching the approved state machine''s documented event pair.';

revoke execute on function public.cancel_appointment(uuid, text, uuid) from public;
revoke execute on function public.cancel_appointment(uuid, text, uuid) from anon;
grant execute on function public.cancel_appointment(uuid, text, uuid) to authenticated;
