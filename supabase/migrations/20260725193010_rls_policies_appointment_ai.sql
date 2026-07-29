-- T-005: Row Level Security policies and table-level grants for all 9
-- Appointment AI tables. Same pattern as
-- 20260720043626_rls_policies.sql: RLS is already enabled on every table
-- (from its create-table migration); we still issue explicit
-- REVOKE ALL + narrow GRANTs so access is self-documenting in this file.
--
-- Configuration tables (locations, services, resources, resource_services,
-- availability_rules, availability_overrides): all active members can
-- read; only owner/admin can write -- per
-- docs/implementation/08-SECURITY-AND-TENANCY.md's existing rule.
--
-- Domain tables (appointments, appointment_events, notification_jobs): all
-- active members can read; NO insert/update/delete grant for authenticated
-- or anon at all in T-005. Booking is not built this sprint (explicitly
-- out of scope) -- the only actual writers so far are the service-role
-- admin client (tests/fixtures) and the two SECURITY DEFINER triggers
-- already attached to appointments. This mirrors the exact precedent
-- already set for `businesses` in T-001: atomic/guarded writes need a
-- future SECURITY DEFINER RPC or scoped policy (Sprint B), not a bare
-- table grant, so leaving these closed now prevents an unguarded direct
-- write path from ever existing.

-- =======================================================================
-- locations
-- =======================================================================

revoke all on public.locations from anon, authenticated;

grant select on public.locations to authenticated;

create policy "locations_select_active_member"
  on public.locations for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

grant insert, update, delete on public.locations to authenticated;

create policy "locations_write_owner_admin"
  on public.locations for insert
  to authenticated
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "locations_update_owner_admin"
  on public.locations for update
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']))
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "locations_delete_owner_admin"
  on public.locations for delete
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

-- =======================================================================
-- services
-- =======================================================================

revoke all on public.services from anon, authenticated;

grant select on public.services to authenticated;

create policy "services_select_active_member"
  on public.services for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

grant insert, update, delete on public.services to authenticated;

create policy "services_write_owner_admin"
  on public.services for insert
  to authenticated
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "services_update_owner_admin"
  on public.services for update
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']))
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "services_delete_owner_admin"
  on public.services for delete
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

-- =======================================================================
-- resources
-- =======================================================================

revoke all on public.resources from anon, authenticated;

grant select on public.resources to authenticated;

create policy "resources_select_active_member"
  on public.resources for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

grant insert, update, delete on public.resources to authenticated;

create policy "resources_write_owner_admin"
  on public.resources for insert
  to authenticated
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "resources_update_owner_admin"
  on public.resources for update
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']))
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "resources_delete_owner_admin"
  on public.resources for delete
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

-- =======================================================================
-- resource_services
-- =======================================================================

revoke all on public.resource_services from anon, authenticated;

grant select on public.resource_services to authenticated;

create policy "resource_services_select_active_member"
  on public.resource_services for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

grant insert, update, delete on public.resource_services to authenticated;

create policy "resource_services_write_owner_admin"
  on public.resource_services for insert
  to authenticated
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "resource_services_update_owner_admin"
  on public.resource_services for update
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']))
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "resource_services_delete_owner_admin"
  on public.resource_services for delete
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

-- =======================================================================
-- availability_rules
-- =======================================================================

revoke all on public.availability_rules from anon, authenticated;

grant select on public.availability_rules to authenticated;

create policy "availability_rules_select_active_member"
  on public.availability_rules for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

grant insert, update, delete on public.availability_rules to authenticated;

create policy "availability_rules_write_owner_admin"
  on public.availability_rules for insert
  to authenticated
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "availability_rules_update_owner_admin"
  on public.availability_rules for update
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']))
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "availability_rules_delete_owner_admin"
  on public.availability_rules for delete
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

-- =======================================================================
-- availability_overrides
-- =======================================================================

revoke all on public.availability_overrides from anon, authenticated;

grant select on public.availability_overrides to authenticated;

create policy "availability_overrides_select_active_member"
  on public.availability_overrides for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

grant insert, update, delete on public.availability_overrides to authenticated;

create policy "availability_overrides_write_owner_admin"
  on public.availability_overrides for insert
  to authenticated
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "availability_overrides_update_owner_admin"
  on public.availability_overrides for update
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']))
  with check (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

create policy "availability_overrides_delete_owner_admin"
  on public.availability_overrides for delete
  to authenticated
  using (public.is_business_member(business_id, array['active'], array['owner', 'admin']));

-- =======================================================================
-- appointments (read-only for authenticated in T-005; see file header)
-- =======================================================================

revoke all on public.appointments from anon, authenticated;

grant select on public.appointments to authenticated;

create policy "appointments_select_active_member"
  on public.appointments for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

-- No INSERT/UPDATE/DELETE grant for authenticated or anon. Writes in this
-- sprint happen only via the service-role admin client (tests/fixtures)
-- and the two SECURITY DEFINER triggers already attached to this table.
-- A real write path (a booking RPC, or a scoped anon policy for the
-- public widget) is Sprint B's job, per the approved T-005 scope.

-- =======================================================================
-- appointment_events (read-only for authenticated in T-005)
-- =======================================================================

revoke all on public.appointment_events from anon, authenticated;

grant select on public.appointment_events to authenticated;

create policy "appointment_events_select_active_member"
  on public.appointment_events for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

-- No INSERT/UPDATE/DELETE grant. This table is append-only and, per its
-- own table comment, has no application-layer update/delete path at all --
-- writes are always server-side (service-role in this sprint's tests; a
-- SECURITY DEFINER function in Sprint B, same pattern as
-- log_audit_event).

-- =======================================================================
-- notification_jobs (read-only for authenticated in T-005)
-- =======================================================================

revoke all on public.notification_jobs from anon, authenticated;

grant select on public.notification_jobs to authenticated;

create policy "notification_jobs_select_active_member"
  on public.notification_jobs for select
  to authenticated
  using (public.is_business_member(business_id, array['active']));

-- No INSERT/UPDATE/DELETE grant. This is an outbox table with no delivery
-- worker in this sprint (see the table's own comment) -- writes are
-- service-role only for now.
