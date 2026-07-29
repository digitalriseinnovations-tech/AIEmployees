-- T-005 review fix: lock down EXECUTE on the new role-aware
-- is_business_member(uuid, text[], text[]) overload, mirroring
-- 20260721204934_lock_down_is_business_member_execute.sql exactly.
--
-- Found during pre-commit review: the previous migration
-- (20260725193009_is_business_member_role_overload.sql) created the
-- overload without an explicit EXECUTE grant. Postgres grants EXECUTE on
-- new functions to PUBLIC by default, so the overload was callable by
-- `anon` directly as an RPC via PostgREST -- verified empirically (anon
-- received a 200 with `data: false` instead of the `42501` permission-denied
-- error its sibling 2-arg function correctly returns). Calling it does not
-- leak row data (auth.uid() is null for anon, so it deterministically
-- returns false, same reasoning as the original T-001 finding), but the
-- inconsistency is a real regression against this project's established
-- "access must be explicit, not inherited from a default" posture, and is
-- fixed here before this table of work is committed rather than left for
-- a later, easy-to-forget pass.
--
-- service_role is deliberately NOT granted EXECUTE, same reasoning as the
-- original lockdown: service_role bypasses RLS and never evaluates the
-- policies that call this function, and no test/utility in this codebase
-- calls it directly.

revoke execute on function public.is_business_member(uuid, text[], text[]) from public;
revoke execute on function public.is_business_member(uuid, text[], text[]) from anon;

grant execute on function public.is_business_member(uuid, text[], text[]) to authenticated;
