import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

/**
 * INTERNAL implementation only.
 *
 * Every function here requires an already-constructed Supabase client to
 * be passed in explicitly — it never constructs one itself. This exists
 * so the authorization logic can be exercised by tests (which run outside
 * any Next.js request scope, so `lib/supabase/server.ts`'s cookie-based
 * client cannot be used there) against a real, signed-in test client.
 *
 * DO NOT import this file from application routes, Server Components, or
 * Server Actions. The public, zero-argument API in `tenant-context.ts` is
 * the only sanctioned entry point for production code — it always
 * resolves the real authenticated server client internally and forwards
 * it to the functions below. Importing this file directly from app code
 * would allow a caller to pass an admin or browser client into an
 * authorization decision, which the public API is specifically designed
 * to make impossible (its exported functions accept no client parameter
 * at all).
 */

export type MembershipRole = "owner" | "admin" | "member";
export type MembershipStatus = "invited" | "active" | "suspended" | "removed";

export type TenantContext = {
  userId: string;
  businessId: string;
  membershipId: string;
  role: MembershipRole;
  membershipStatus: MembershipStatus;
};

export type AccessibleBusiness = {
  businessId: string;
  membershipId: string;
  role: MembershipRole;
  businessName: string;
  businessSlug: string;
};

export type AuthzFailureReason =
  | "unauthenticated"
  | "no_active_membership"
  | "insufficient_role"
  | "invalid_business_id";

export type AuthzResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: AuthzFailureReason };

type Client = SupabaseClient<Database>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidBusinessId(
  candidate: unknown,
): candidate is string {
  return typeof candidate === "string" && UUID_PATTERN.test(candidate);
}

/**
 * Requires an authenticated user. Never trusts anything but the session
 * the given client itself resolves — there is no user-id parameter here
 * to forge.
 */
export async function requireUserInternal(
  supabase: Client,
): Promise<AuthzResult<{ userId: string }>> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) {
    return { ok: false, reason: "unauthenticated" };
  }
  return { ok: true, value: { userId: data.user.id } };
}

/**
 * The core primitive: one query resolves membership id, role, and status
 * together from a single row, scoped to the caller's own resolved user id
 * and an explicit `status = 'active'` filter (redundant with RLS by
 * design — see docs/implementation/08-SECURITY-AND-TENANCY.md).
 * invited/suspended/removed all fall through to the same
 * `no_active_membership` result as "no row at all" — never distinguished
 * in the response, to avoid revealing to a caller which of those applies.
 */
export async function verifyActiveMembershipInternal(
  businessId: string,
  supabase: Client,
): Promise<AuthzResult<TenantContext>> {
  const userResult = await requireUserInternal(supabase);
  if (!userResult.ok) return userResult;

  const { data, error } = await supabase
    .from("business_memberships")
    .select("id, role, status")
    .eq("business_id", businessId)
    .eq("user_id", userResult.value.userId)
    .eq("status", "active")
    .maybeSingle();

  if (error || !data) {
    return { ok: false, reason: "no_active_membership" };
  }

  return {
    ok: true,
    value: {
      userId: userResult.value.userId,
      businessId,
      membershipId: data.id,
      role: data.role as MembershipRole,
      membershipStatus: data.status as MembershipStatus,
    },
  };
}

/**
 * Pure, synchronous role gate over an already-resolved context. Composable
 * for call sites that already hold a context and want to gate one
 * specific action, independent of the combined helper below.
 */
export function assertRoleInternal(
  context: TenantContext,
  allowedRoles: MembershipRole[],
): AuthzResult<TenantContext> {
  if (!allowedRoles.includes(context.role)) {
    return { ok: false, reason: "insufficient_role" };
  }
  return { ok: true, value: context };
}

/**
 * The main combined entry point: resolve a trusted tenant context for an
 * already-known-valid business id, optionally gated by role.
 */
export async function requireTenantContextInternal(
  businessId: string,
  supabase: Client,
  options?: { allowedRoles?: MembershipRole[] },
): Promise<AuthzResult<TenantContext>> {
  const membershipResult = await verifyActiveMembershipInternal(
    businessId,
    supabase,
  );
  if (!membershipResult.ok) return membershipResult;
  if (options?.allowedRoles) {
    return assertRoleInternal(membershipResult.value, options.allowedRoles);
  }
  return membershipResult;
}

/**
 * The business-switching entry point: validates that an UNTRUSTED
 * candidate (from a cookie, header, URL, or client state) is even a
 * well-formed UUID before attempting any membership check. Stateless —
 * every call re-verifies fresh against the database; nothing is cached
 * or trusted from a prior request.
 */
export async function resolveSelectedBusinessInternal(
  candidateBusinessId: string | null | undefined,
  supabase: Client,
  options?: { allowedRoles?: MembershipRole[] },
): Promise<AuthzResult<TenantContext>> {
  if (!isValidBusinessId(candidateBusinessId)) {
    return { ok: false, reason: "invalid_business_id" };
  }
  return requireTenantContextInternal(candidateBusinessId, supabase, options);
}

/**
 * Lists only the businesses where the caller currently holds an ACTIVE
 * membership. Two queries (memberships, then businesses by id) rather
 * than a single PostgREST embedded join — deliberately, to avoid relying
 * on embedding-direction type inference (to-one vs to-many) being
 * correct; this is simpler to reason about and to keep correct over time.
 */
export async function listAccessibleBusinessesInternal(
  supabase: Client,
): Promise<AuthzResult<AccessibleBusiness[]>> {
  const userResult = await requireUserInternal(supabase);
  if (!userResult.ok) return userResult;

  const { data: memberships, error: membershipError } = await supabase
    .from("business_memberships")
    .select("id, business_id, role")
    .eq("user_id", userResult.value.userId)
    .eq("status", "active");

  if (membershipError || !memberships || memberships.length === 0) {
    return { ok: true, value: [] };
  }

  const businessIds = memberships.map((m) => m.business_id);
  const { data: businesses, error: businessError } = await supabase
    .from("businesses")
    .select("id, name, slug")
    .in("id", businessIds);

  if (businessError || !businesses) {
    return { ok: true, value: [] };
  }

  const businessById = new Map(businesses.map((b) => [b.id, b]));

  return {
    ok: true,
    value: memberships.map((m) => {
      const business = businessById.get(m.business_id);
      return {
        businessId: m.business_id,
        membershipId: m.id,
        role: m.role as MembershipRole,
        businessName: business?.name ?? "",
        businessSlug: business?.slug ?? "",
      };
    }),
  };
}

export async function hasAnyActiveMembershipInternal(
  supabase: Client,
): Promise<boolean> {
  const userResult = await requireUserInternal(supabase);
  if (!userResult.ok) return false;

  const { data, error } = await supabase
    .from("business_memberships")
    .select("id")
    .eq("user_id", userResult.value.userId)
    .eq("status", "active")
    .limit(1);

  if (error) return false;
  return (data?.length ?? 0) > 0;
}
