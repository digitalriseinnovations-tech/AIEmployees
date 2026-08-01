import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

export type AppointmentReadinessChecklist = {
  hasActiveLocation: boolean;
  hasActiveService: boolean;
  hasActiveResource: boolean;
  hasCapabilityMapping: boolean;
  hasValidAvailability: boolean;
};

export type AppointmentReadiness = {
  status: "ready" | "configuring";
  checklist: AppointmentReadinessChecklist;
};

/**
 * The single reusable readiness calculation for Appointment AI's
 * activation gate, per docs/appointment-ai/01-PRODUCT-CONTRACT.md §6 and
 * this task's explicit instruction not to compute readiness independently
 * in more than one place. Every caller (the workspace status card, the
 * configuration overview page) must go through this function.
 *
 * "Ready" requires a real, ACTIVE, CONNECTED setup, not merely rows
 * existing: an inactive location/service/resource, a capability mapping
 * pointing at a since-deactivated resource or service, or an availability
 * rule attached to a resource that isn't actually bookable (no active
 * capability mapping) all correctly keep the business at "configuring".
 *
 * Takes an already-authenticated, RLS-scoped client (never constructs one
 * itself) -- same DI convention as lib/appointments/availability.ts and
 * lib/appointments/booking.ts.
 */
export async function computeAppointmentReadiness(
  supabase: Client,
  businessId: string,
): Promise<AppointmentReadiness> {
  const { data: activeLocations } = await supabase
    .from("locations")
    .select("id")
    .eq("business_id", businessId)
    .eq("is_active", true)
    .limit(1);
  const hasActiveLocation = (activeLocations?.length ?? 0) > 0;

  const { data: activeServices } = await supabase
    .from("services")
    .select("id")
    .eq("business_id", businessId)
    .eq("is_active", true);
  const activeServiceIds = new Set((activeServices ?? []).map((s) => s.id));
  const hasActiveService = activeServiceIds.size > 0;

  const { data: activeResources } = await supabase
    .from("resources")
    .select("id")
    .eq("business_id", businessId)
    .eq("is_active", true);
  const activeResourceIds = new Set((activeResources ?? []).map((r) => r.id));
  const hasActiveResource = activeResourceIds.size > 0;

  const { data: mappings } = await supabase
    .from("resource_services")
    .select("resource_id, service_id")
    .eq("business_id", businessId);
  const validMappings = (mappings ?? []).filter(
    (m) => activeResourceIds.has(m.resource_id) && activeServiceIds.has(m.service_id),
  );
  const hasCapabilityMapping = validMappings.length > 0;
  const bookableResourceIds = new Set(validMappings.map((m) => m.resource_id));

  const { data: rules } = await supabase
    .from("availability_rules")
    .select("resource_id")
    .eq("business_id", businessId);
  const hasValidAvailability = (rules ?? []).some((r) => bookableResourceIds.has(r.resource_id));

  const checklist: AppointmentReadinessChecklist = {
    hasActiveLocation,
    hasActiveService,
    hasActiveResource,
    hasCapabilityMapping,
    hasValidAvailability,
  };

  const status = Object.values(checklist).every(Boolean) ? "ready" : "configuring";
  return { status, checklist };
}
