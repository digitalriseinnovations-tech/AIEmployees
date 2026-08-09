-- T-009: adds p_notes to public_confirm_appointment_hold.
--
-- This task's own UX spec groups the optional booking note with the
-- contact-details step ("Patient information: full name, email, phone,
-- optional non-clinical booking note"), collected AFTER a slot is already
-- held, not before -- unlike the Clinic Workspace's staff-facing manual
-- booking flow (T-008), where the note is captured at hold time because
-- staff already know it before picking a slot. public_hold_appointment_slot
-- keeps its own p_notes parameter (unused by the public UI, harmless to
-- leave) for the rare case a future caller does have it that early;
-- confirm is where the public flow actually sets it.
--
-- Same Postgres gotcha as every prior "add a parameter to an existing
-- RPC" migration in this repo: an added parameter is a new overload, not
-- a replacement, so the old signature is dropped first.

drop function if exists public.public_confirm_appointment_hold(uuid, text, text, text, text, uuid);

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
  if p_contact_email is null or btrim(p_contact_email) = '' then
    raise exception 'Patient email is required';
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
  'Public-booking counterpart to confirm_appointment_hold. Authorized by access_token (minted at hold time) instead of business membership. Resolves the patient contact by exact email match within the business (creating one if none exists). p_notes (added here) is the public flow''s actual notes-capture point, collected alongside contact details rather than at hold time.';

revoke execute on function public.public_confirm_appointment_hold(uuid, text, text, text, text, text, uuid) from public;
revoke execute on function public.public_confirm_appointment_hold(uuid, text, text, text, text, text, uuid) from anon;
revoke execute on function public.public_confirm_appointment_hold(uuid, text, text, text, text, text, uuid) from authenticated;
