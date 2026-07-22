-- T-001: Row Level Security policies and table-level grants.
--
-- Every table already has RLS enabled (from its create-table migration).
-- With RLS enabled, a command with NO matching policy for a role is denied
-- by default — so simply not writing an INSERT policy for `businesses`,
-- for example, already blocks all inserts for the `authenticated` role
-- without needing an explicit REVOKE. We still issue explicit
-- REVOKE ALL + narrow GRANTs below rather than relying on that default
-- alone, so access is self-documenting in this file and not dependent on
-- assumptions about Supabase's default template privileges.

-- =======================================================================
-- profiles
-- =======================================================================

revoke all on public.profiles from anon, authenticated;

-- A user may read their own profile.
grant select on public.profiles to authenticated;

create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

-- A user may update only the permitted fields on their own profile.
-- Column-level GRANT (not just the RLS row filter) prevents updating any
-- column outside this list, including id/created_at, even on their own row.
grant update (full_name, avatar_url, phone) on public.profiles to authenticated;

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- No INSERT policy/grant: rows are created only by handle_new_user().
-- No DELETE policy/grant: profile deletion follows auth.users deletion via
-- the ON DELETE CASCADE foreign key, not direct client deletion.
-- Unauthenticated (anon) has no grant at all, so anon reads/writes nothing.

-- =======================================================================
-- businesses
-- =======================================================================

revoke all on public.businesses from anon, authenticated;

-- A user may read a business only where they hold an ACTIVE membership.
-- invited/suspended/removed memberships intentionally do not satisfy this.
grant select on public.businesses to authenticated;

create policy "businesses_select_active_member"
  on public.businesses for select
  to authenticated
  using (public.is_business_member(id, array['active']));

-- No INSERT/UPDATE/DELETE policy or grant for the authenticated role in
-- T-001. Business creation must atomically create the business row AND its
-- owner membership together — that atomic operation is a future
-- SECURITY DEFINER RPC (T-005), not a bare table insert. Leaving INSERT
-- closed here prevents an orphaned business with no owner membership.
-- Unauthenticated (anon) has no grant at all, so anon reads nothing.

-- =======================================================================
-- business_memberships
-- =======================================================================

revoke all on public.business_memberships from anon, authenticated;

-- A user may read only their own membership rows — no broader
-- membership-management (e.g. "list all members of my business") access
-- yet; that belongs to a later task per instruction.
grant select on public.business_memberships to authenticated;

create policy "business_memberships_select_own"
  on public.business_memberships for select
  to authenticated
  using (user_id = auth.uid());

-- No INSERT/UPDATE/DELETE policy or grant for the authenticated role in
-- T-001. Team invitation and membership management policies belong to a
-- later task. Unauthenticated (anon) has no grant at all, so anon reads
-- nothing.
