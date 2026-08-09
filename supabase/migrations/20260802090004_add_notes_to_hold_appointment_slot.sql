-- T-008: adds p_notes to hold_appointment_slot -- the "short non-clinical
-- booking note" this task's patient/manual-booking flow captures at the
-- same moment as patient_type. authenticated clients have no direct
-- UPDATE grant on appointments (T-005's deliberate design -- all writes
-- go through RPCs), so this is the only way to set notes at all, and
-- doing it at hold time (alongside patient_type) avoids adding yet
-- another RPC for what is, in practice, always called in the same breath.

drop function if exists public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid, text);

create or replace function public.hold_appointment_slot(
  p_business_id uuid,
  p_service_id uuid,
  p_resource_id uuid,
  p_starts_at timestamptz,
  p_source_channel text default 'website',
  p_hold_minutes integer default 2,
  p_correlation_id uuid default null,
  p_patient_type text default null,
  p_notes text default null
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
      starts_at, ends_at, status, held_until, source_channel, patient_type, notes
    ) values (
      p_business_id, v_location_id, p_resource_id, p_service_id,
      p_starts_at, v_ends_at, 'held', v_held_until, p_source_channel, p_patient_type, p_notes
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
  'Atomically holds a slot for a resource/service, protected by the appointments_no_overlapping_bookings exclusion constraint. A conflict is returned as conflict=true, never a raised exception. p_patient_type and p_notes (T-008) are optional and stored directly on the held row.';

revoke execute on function public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid, text, text) from public;
revoke execute on function public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid, text, text) from anon;
grant execute on function public.hold_appointment_slot(uuid, uuid, uuid, timestamptz, text, integer, uuid, text, text) to authenticated;
