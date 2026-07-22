import { createClient } from "@/lib/supabase/server";

export type MembershipRole = "owner" | "admin" | "member";

export type AuthorizedBusinessContext = {
  userId: string;
  businessId: string;
  role: MembershipRole;
};

export type TenantAccessResult =
  | { ok: true; context: AuthorizedBusinessContext }
  | { ok: false; reason: "unauthenticated" | "no_active_membership" };

/**
 * Resolves the authenticated user and verifies they have an ACTIVE
 * membership in the given business, via the caller's own RLS-scoped
 * session (never the admin client).
 *
 * This is a minimal foundation for T-002's full tenant-scoped data-access
 * layer — it is NOT a replacement for it. It never trusts a browser-supplied
 * business id on its own; every lookup here is filtered by the
 * server-resolved `auth.uid()` via the authenticated client and RLS, so a
 * caller cannot see another user's membership rows regardless of what
 * businessId is passed in.
 */
export async function getAuthorizedBusinessContext(
  businessId: string,
): Promise<TenantAccessResult> {
  const supabase = await createClient();

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData?.user) {
    return { ok: false, reason: "unauthenticated" };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("business_memberships")
    .select("role, status")
    .eq("business_id", businessId)
    .eq("user_id", userData.user.id)
    .eq("status", "active")
    .maybeSingle();

  if (membershipError || !membership) {
    return { ok: false, reason: "no_active_membership" };
  }

  return {
    ok: true,
    context: {
      userId: userData.user.id,
      businessId,
      role: membership.role as MembershipRole,
    },
  };
}

/**
 * Whether the current authenticated user has ANY active membership,
 * without scoping to a specific business. Used by the diagnostic route
 * only — not a substitute for getAuthorizedBusinessContext when a
 * specific business is being accessed.
 */
export async function hasAnyActiveMembership(): Promise<boolean> {
  const supabase = await createClient();

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData?.user) return false;

  const { data, error } = await supabase
    .from("business_memberships")
    .select("id")
    .eq("user_id", userData.user.id)
    .eq("status", "active")
    .limit(1);

  if (error) return false;
  return (data?.length ?? 0) > 0;
}
