-- T-001 hardening: lock down EXECUTE on is_business_member() to the roles
-- that actually need it.
--
-- Postgres grants EXECUTE on newly created functions to PUBLIC by default —
-- unlike tables, which default-deny. is_business_member() was created in
-- 20260720043625_functions_and_triggers.sql without an explicit EXECUTE
-- grant, so it was callable by anon and authenticated alike (including
-- directly as an RPC via PostgREST, not just from within the RLS policy
-- that uses it). Calling it does not leak row data — for an unauthenticated
-- caller auth.uid() is null, so the function deterministically returns
-- false — but it should never have been reachable by anon at all, for the
-- same "access must be explicit, not inherited from a default" reasoning
-- already applied to every table grant in this project.
--
-- This migration does not change the function's logic (see
-- 20260720043625_functions_and_triggers.sql, left untouched) and does not
-- alter any RLS policy — it only narrows who may EXECUTE it.
--
-- service_role is deliberately NOT granted EXECUTE here: service_role
-- bypasses RLS entirely (it never evaluates the businesses_select_active_member
-- policy that calls this function), and no test or administrative utility
-- in this codebase calls is_business_member() directly — grep confirms its
-- only caller is the RLS policy itself. Granting service_role EXECUTE today
-- would be an unused, unjustified privilege. If a future task adds a
-- controlled test or admin utility that needs to call this function
-- directly, grant it explicitly in that task's own migration, not here.

revoke execute on function public.is_business_member(uuid, text[]) from public;
revoke execute on function public.is_business_member(uuid, text[]) from anon;

grant execute on function public.is_business_member(uuid, text[]) to authenticated;
