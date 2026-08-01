import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { requireTenantContextInternal } from "@/lib/auth/tenant-context-internal";

type Client = SupabaseClient<Database>;

export type AvailabilityActionResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "invalid_input"
        | "not_permitted"
        | "unknown_resource"
        | "overlapping_range"
        | "duplicate_range"
        | "server_error";
      fieldErrors?: { dayOfWeek?: string; startTime?: string; endTime?: string };
    };

const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

const availabilitySchema = z
  .object({
    resourceId: z.string().uuid(),
    dayOfWeek: z.coerce.number().int().min(0).max(6),
    startTime: z.string().regex(timePattern, "Enter a valid time (HH:MM)"),
    endTime: z.string().regex(timePattern, "Enter a valid time (HH:MM)"),
  })
  .refine((data) => toMinutes(data.endTime) > toMinutes(data.startTime), {
    message: "End time must be later than start time",
    path: ["endTime"],
  });

export function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * INTERNAL implementation only -- see location-internal.ts for the
 * pattern this follows. Overnight ranges are rejected (end must be later
 * than start, same calendar day) -- this MVP has no cross-midnight
 * concept, matching docs/appointment-ai/03-DATA-MODEL.md's
 * `end_time > start_time` check constraint; this validation gives a
 * clean error before ever reaching that constraint. Overlapping ranges
 * for the same resource/day are rejected here at the application layer
 * (the database only rejects EXACT duplicates via its unique constraint,
 * not partial overlaps) -- multiple NON-overlapping ranges on the same
 * day (a split shift) remain fully supported.
 */
export async function addAvailabilityRuleInternal(
  supabase: Client,
  businessId: string,
  input: { resourceId: unknown; dayOfWeek: unknown; startTime: unknown; endTime: unknown },
): Promise<AvailabilityActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const parsed = availabilitySchema.safeParse(input);
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return {
      ok: false,
      reason: "invalid_input",
      fieldErrors: {
        dayOfWeek: flat.dayOfWeek?.[0],
        startTime: flat.startTime?.[0],
        endTime: flat.endTime?.[0],
      },
    };
  }
  const { resourceId, dayOfWeek, startTime, endTime } = parsed.data;

  const { data: resource } = await supabase
    .from("resources")
    .select("id")
    .eq("id", resourceId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!resource) return { ok: false, reason: "unknown_resource" };

  const { data: existingRules } = await supabase
    .from("availability_rules")
    .select("start_time, end_time")
    .eq("business_id", businessId)
    .eq("resource_id", resourceId)
    .eq("day_of_week", dayOfWeek);

  const newStartMinutes = toMinutes(startTime);
  const newEndMinutes = toMinutes(endTime);
  const overlaps = (existingRules ?? []).some((rule) =>
    rangesOverlap(
      newStartMinutes,
      newEndMinutes,
      toMinutes(rule.start_time.slice(0, 5)),
      toMinutes(rule.end_time.slice(0, 5)),
    ),
  );
  if (overlaps) return { ok: false, reason: "overlapping_range" };

  const { error } = await supabase.from("availability_rules").insert({
    business_id: businessId,
    resource_id: resourceId,
    day_of_week: dayOfWeek,
    start_time: startTime,
    end_time: endTime,
  });
  if (error) {
    if (error.code === "23505") return { ok: false, reason: "duplicate_range" };
    return { ok: false, reason: "server_error" };
  }

  return { ok: true };
}

/**
 * Removes one weekly availability time range. Hard delete is safe here --
 * per docs/appointment-ai/03-DATA-MODEL.md, availability_rules is
 * forward-looking configuration, not a historical record.
 */
export async function removeAvailabilityRuleInternal(
  supabase: Client,
  businessId: string,
  ruleId: string,
): Promise<AvailabilityActionResult> {
  const authz = await requireTenantContextInternal(businessId, supabase, {
    allowedRoles: ["owner", "admin"],
  });
  if (!authz.ok) return { ok: false, reason: "not_permitted" };

  const { error } = await supabase
    .from("availability_rules")
    .delete()
    .eq("id", ruleId)
    .eq("business_id", businessId);
  if (error) return { ok: false, reason: "server_error" };

  return { ok: true };
}
