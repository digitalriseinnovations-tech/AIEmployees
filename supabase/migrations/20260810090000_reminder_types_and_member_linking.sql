-- T-010: schema groundwork for the reminder engine and the practitioner
-- account-linking picker.
--
-- 1) notification_jobs.notification_type gains three ACTIVE types
--    (reminder_24h, reminder_2h -- created and sent by the new reminder
--    worker in this sprint) and three DORMANT types (follow_up,
--    review_request, rebook_reminder -- schema-ready for a future sprint,
--    per this task's explicit "prepare, do not activate" instruction; no
--    code in this sprint ever inserts a row with one of these three).
--    A CHECK constraint can't be alter-added incrementally, so it is
--    dropped and recreated with the expanded list -- existing rows are
--    unaffected since their values are already in the allowed set.
--
-- 2) list_business_members_for_linking -- resources.linked_user_id was
--    added in T-008 but nothing could ever populate it: an owner/admin
--    picking "which team member is this practitioner" needs to see
--    teammates' display names, but profiles' own RLS
--    (profiles_select_own, T-001) only lets a user read their OWN profile
--    row, by design. resources itself already has a blanket
--    owner/admin UPDATE grant (T-007's resources_update_owner_admin), so
--    the write path needs no change -- only this narrow, read-only,
--    business-scoped, role-gated RPC to power the picker.

alter table public.notification_jobs
  drop constraint notification_jobs_type_check;

alter table public.notification_jobs
  add constraint notification_jobs_type_check check (notification_type in (
    'confirmation', 'reschedule', 'cancellation',
    'reminder_24h', 'reminder_2h',
    'follow_up', 'review_request', 'rebook_reminder'
  ));

comment on constraint notification_jobs_type_check on public.notification_jobs is
  'reminder_24h/reminder_2h are active as of T-010 (lib/appointments/reminders.ts). follow_up/review_request/rebook_reminder are schema-only placeholders for a future sprint -- no code path inserts them yet.';

create or replace function public.list_business_members_for_linking(
  p_business_id uuid
)
returns table (
  user_id uuid,
  full_name text
)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select bm.user_id, p.full_name
  from public.business_memberships bm
  join public.profiles p on p.id = bm.user_id
  where bm.business_id = p_business_id
    and bm.status = 'active'
    and public.is_business_member(p_business_id, array['active'], array['owner', 'admin']);
$$;

comment on function public.list_business_members_for_linking is
  'Read-only, business-scoped list of active teammates'' display names, for the "link this practitioner to a team member" picker (app/appointments/resources). Restricted to callers who are themselves an active owner/admin of the same business -- profiles has no cross-member read grant otherwise (profiles_select_own, T-001).';

revoke execute on function public.list_business_members_for_linking(uuid) from public;
revoke execute on function public.list_business_members_for_linking(uuid) from anon;
grant execute on function public.list_business_members_for_linking(uuid) to authenticated;
