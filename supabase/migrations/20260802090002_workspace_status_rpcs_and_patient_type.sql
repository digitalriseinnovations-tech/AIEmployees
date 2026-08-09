-- T-008: two new booking-state-machine RPCs the Clinic Workspace needs
-- (mark_appointment_completed, mark_appointment_no_show) -- the one real
-- gap T-006 deliberately left for "Sprint C" (per
-- docs/appointment-ai/04-BOOKING-STATE-MACHINE.md: "Not automatic for
-- MVP -- no background job auto-marks appointments as completed... a
-- staff member acts"). Same SECURITY DEFINER pattern, same
-- any-active-member permission level as hold/confirm/reschedule/cancel
-- (docs/appointment-ai/03-DATA-MODEL.md's "booking is an operational
-- action, not configuration" -- this is a workspace/receptionist action,
-- not a config change).
--
-- Also extends hold_appointment_slot with an optional p_patient_type
-- parameter, so patient_type is captured at the moment the slot is first
-- held (matching how source_channel already works) rather than needing a
-- separate update path. Postgres treats an added parameter as a new
-- function signature, not a replacement of the old one -- the old 7-arg
-- overload is explicitly dropped first so exactly one version exists.

-- ---------------------------------------------------------------------
-- mark_appointment_completed
-- ---------------------------------------------------------------------
create or replace function public.mark_appointment_completed(
  p_appointment_id uuid,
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
begin
  select a.business_id, a.status into v_business_id, v_status
  from public.appointments a
  where a.id = p_appointment_id;

  if v_business_id is null then
    raise exception 'Appointment not found';
  end if;

  if not public.is_business_member(v_business_id, array['active']) then
    raise exception 'Not permitted to act on this business';
  end if;

  if v_status <> 'confirmed' then
    raise exception 'Only a confirmed appointment can be marked completed';
  end if;

  update public.appointments
  set status = 'completed'
  where id = p_appointment_id;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.completed', 'staff_user', auth.uid(), v_correlation_id
  );

  perform public.log_audit_event(
    'appointment.completed',
    v_business_id,
    jsonb_build_object('appointment_id', p_appointment_id, 'correlation_id', v_correlation_id)
  );

  return query select p_appointment_id, 'completed'::text, v_correlation_id;
end;
$$;

comment on function public.mark_appointment_completed is
  'Marks a confirmed appointment as completed -- an explicit staff action, never inferred merely because the scheduled time has passed.';

revoke execute on function public.mark_appointment_completed(uuid, uuid) from public;
revoke execute on function public.mark_appointment_completed(uuid, uuid) from anon;
grant execute on function public.mark_appointment_completed(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- mark_appointment_no_show
-- ---------------------------------------------------------------------
create or replace function public.mark_appointment_no_show(
  p_appointment_id uuid,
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
begin
  select a.business_id, a.status into v_business_id, v_status
  from public.appointments a
  where a.id = p_appointment_id;

  if v_business_id is null then
    raise exception 'Appointment not found';
  end if;

  if not public.is_business_member(v_business_id, array['active']) then
    raise exception 'Not permitted to act on this business';
  end if;

  if v_status <> 'confirmed' then
    raise exception 'Only a confirmed appointment can be marked no-show';
  end if;

  update public.appointments
  set status = 'no_show'
  where id = p_appointment_id;

  insert into public.appointment_events (
    business_id, appointment_id, event_type, actor_type, actor_id, correlation_id
  ) values (
    v_business_id, p_appointment_id, 'appointment.no_show', 'staff_user', auth.uid(), v_correlation_id
  );

  perform public.log_audit_event(
    'appointment.no_show',
    v_business_id,
    jsonb_build_object('appointment_id', p_appointment_id, 'correlation_id', v_correlation_id)
  );

  return query select p_appointment_id, 'no_show'::text, v_correlation_id;
end;
$$;

comment on function public.mark_appointment_no_show is
  'Marks a confirmed appointment as no_show -- an explicit staff action, distinct from cancellation.';

revoke execute on function public.mark_appointment_no_show(uuid, uuid) from public;
revoke execute on function public.mark_appointment_no_show(uuid, uuid) from anon;
grant execute on function public.mark_appointment_no_show(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- hold_appointment_slot: add p_patient_type
-- ---------------------------------------------------------------------
drop function if exists public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid);

create or replace function public.hold_appointment_slot(
  p_business_id uuid,
  p_service_id uuid,
  p_resource_id uuid,
  p_starts_at timestamptz,
  p_source_channel text default 'website',
  p_hold_minutes integer default 2,
  p_correlation_id uuid default null,
  p_patient_type text default null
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
  if p_patient_type is not null and p_patient_type not in ('new_patient', 'existing_patient') then
    raise exception 'Invalid patient_type';
  end if;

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
      starts_at, ends_at, status, held_until, source_channel, patient_type
    ) values (
      p_business_id, v_location_id, p_resource_id, p_service_id,
      p_starts_at, v_ends_at, 'held', v_held_until, p_source_channel, p_patient_type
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
  'Atomically holds a slot for a resource/service, protected by the appointments_no_overlapping_bookings exclusion constraint. A conflict is returned as conflict=true, never a raised exception. p_patient_type (added T-008) is optional and stored directly on the held row -- new_patient/existing_patient or null.';

revoke execute on function public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid, text) from public;
revoke execute on function public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid, text) from anon;
grant execute on function public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid, text) to authenticated;
