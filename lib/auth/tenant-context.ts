import "server-only";

import { createClient } from "@/lib/supabase/server";
import {
  requireUserInternal,
  requireTenantContextInternal,
  assertRoleInternal,
  resolveSelectedBusinessInternal,
  listAccessibleBusinessesInternal,
  hasAnyActiveMembershipInternal,
  type MembershipRole,
  type MembershipStatus,
  type TenantContext,
  type AccessibleBusiness,
  type AuthzFailureReason,
  type AuthzResult,
} from "@/lib/auth/tenant-context-internal";

export type {
  MembershipRole,
  MembershipStatus,
  TenantContext,
  AccessibleBusiness,
  AuthzFailureReason,
  AuthzResult,
};

/**
 * Public, production-facing tenant/authorization API.
 *
 * Every function here takes NO Supabase client parameter — it always
 * resolves the real authenticated server client (lib/supabase/server.ts)
 * internally. There is no way for a caller to pass in an admin or browser
 * client; the signatures below simply do not accept one. This is the
 * only sanctioned entry point for application code.
 *
 * See lib/auth/tenant-context-internal.ts for the actual logic and for
 * why the hosted integration test suite imports that module directly
 * instead of this one.
 */

/** Requires an authenticated user. */
export async function requireUser() {
  const supabase = await createClient();
  return requireUserInternal(supabase);
}

/**
 * Resolves a trusted tenant context for the given business id, optionally
 * gated by role. This is the main entry point for server-side code that
 * already knows it has a syntactically valid business id (e.g. from a
 * database row it already trusts) and wants a verified context for it.
 * For a business id sourced from a cookie, header, URL, or other
 * browser-influenced input, use `resolveSelectedBusiness` instead.
 */
export async function requireTenantContext(
  businessId: string,
  options?: { allowedRoles?: MembershipRole[] },
) {
  const supabase = await createClient();
  return requireTenantContextInternal(businessId, supabase, options);
}

/**
 * Pure role gate over an already-resolved context. Composable for call
 * sites that already hold a context and want to gate one specific action.
 */
export function assertRole(
  context: TenantContext,
  allowedRoles: MembershipRole[],
) {
  return assertRoleInternal(context, allowedRoles);
}

/**
 * The business-switching entry point. Validates an UNTRUSTED candidate
 * business id (from a cookie, header, URL, or client state) is a
 * well-formed UUID, then re-verifies active membership fresh — every
 * call, never cached. Any future "current business" selection mechanism
 * must route through this function, never through `requireTenantContext`
 * directly with an unvalidated value.
 */
export async function resolveSelectedBusiness(
  candidateBusinessId: string | null | undefined,
  options?: { allowedRoles?: MembershipRole[] },
) {
  const supabase = await createClient();
  return resolveSelectedBusinessInternal(candidateBusinessId, supabase, options);
}

/** Lists only the businesses where the caller holds an ACTIVE membership. */
export async function listAccessibleBusinesses() {
  const supabase = await createClient();
  return listAccessibleBusinessesInternal(supabase);
}

/** Whether the current authenticated user has any active membership at all. */
export async function hasAnyActiveMembership() {
  const supabase = await createClient();
  return hasAnyActiveMembershipInternal(supabase);
}

/**
 * @deprecated Use `requireTenantContext` instead. Kept temporarily for
 * backward compatibility — there are currently zero application callers,
 * so this is scheduled for removal once that remains true through the
 * next task that would otherwise adopt it. This wrapper has no logic of
 * its own; it only forwards to `requireTenantContext` and reshapes the
 * result to the original `{ok, context}` field name.
 */
export async function getAuthorizedBusinessContext(businessId: string) {
  const result = await requireTenantContext(businessId);
  if (result.ok) {
    return { ok: true as const, context: result.value };
  }
  return { ok: false as const, reason: result.reason };
}
