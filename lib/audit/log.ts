import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

/**
 * Minimal audit-event foundation (T-003). Only "user.signed_out" is logged
 * through this generic helper — "business.created" and
 * "business_membership.created" are logged directly, atomically, inside
 * the `create_business_with_owner` database function (same transaction as
 * the rows they describe), never via this path.
 */
export type AuditEventType = "user.signed_out";

export async function logAuditEvent(
  eventType: AuditEventType,
  options?: { businessId?: string; metadata?: Record<string, Json> },
): Promise<void> {
  try {
    const supabase = await createClient();
    await supabase.rpc("log_audit_event", {
      p_event_type: eventType,
      p_business_id: options?.businessId ?? undefined,
      p_metadata: options?.metadata ?? {},
    });
  } catch {
    // Audit logging must never break the primary action it's attached to
    // (e.g. sign-out must still succeed even if this insert fails).
  }
}
