import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

export type PublicService = {
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number;
};

export type PublicResource = {
  id: string;
  name: string;
  title: string | null;
  specialty: string | null;
  bio: string | null;
  photoUrl: string | null;
  qualifications: string[] | null;
  languages: string[] | null;
  areasOfFocus: string[] | null;
};

export type BusinessHoursRow = { dayOfWeek: number; opens: string; closes: string };

export type PublicClinicConfig = {
  businessId: string;
  businessName: string;
  slug: string;
  logoUrl: string | null;
  description: string | null;
  timezone: string;
  locationName: string | null;
  address: string | null;
  phone: string | null;
  services: PublicService[];
  resources: PublicResource[];
  resourceServiceLinks: { resourceId: string; serviceId: string }[];
  businessHours: BusinessHoursRow[];
};

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday-first for display

/**
 * The single read path for everything the public booking page
 * (app/book/[slug]) needs -- explicit column selection throughout (never
 * `select *`), and every query is scoped by the resolved businessId, which
 * itself is only ever resolved from the URL's slug via THIS function, once,
 * server-side. Returns null for a missing OR inactive business -- the
 * caller renders the same generic "not available" state either way, so a
 * request can never distinguish "no such clinic" from "clinic suspended".
 *
 * Deliberately used with the service-role admin client only (see
 * lib/supabase/admin.ts) -- not because RLS is loosened for anon (it isn't;
 * no new anon grant exists anywhere in this task), but because this is the
 * single, reviewable server-side boundary that enforces "only this
 * business's data, only its public-safe columns" instead of spreading that
 * guarantee across several new RLS policies.
 */
export async function fetchPublicClinicConfig(supabase: Client, slug: string): Promise<PublicClinicConfig | null> {
  const { data: business } = await supabase
    .from("businesses")
    .select("id, name, slug, status, timezone, logo_url, description")
    .eq("slug", slug)
    .maybeSingle();
  if (!business || business.status !== "active") return null;

  const { data: location } = await supabase
    .from("locations")
    .select("name, address, phone")
    .eq("business_id", business.id)
    .eq("is_active", true)
    .maybeSingle();

  const { data: servicesRaw } = await supabase
    .from("services")
    .select("id, name, description, duration_minutes")
    .eq("business_id", business.id)
    .eq("is_active", true)
    .order("name");

  // Explicit allow-list, deliberately never `select *`: this is the one
  // boundary anon/patient traffic's practitioner data flows through, so
  // every column named here is a column that becomes public. Private
  // fields (linked_user_id, and any future email/phone/internal-notes
  // column) must never be added to this list.
  const { data: resourcesRaw } = await supabase
    .from("resources")
    .select("id, name, title, specialty, bio, photo_url, qualifications, languages, areas_of_focus")
    .eq("business_id", business.id)
    .eq("is_active", true)
    .order("name");

  const resourceIds = (resourcesRaw ?? []).map((r) => r.id);
  const { data: linksRaw } =
    resourceIds.length > 0
      ? await supabase
          .from("resource_services")
          .select("resource_id, service_id")
          .eq("business_id", business.id)
          .in("resource_id", resourceIds)
      : { data: [] as { resource_id: string; service_id: string }[] };

  const { data: rulesRaw } =
    resourceIds.length > 0
      ? await supabase
          .from("availability_rules")
          .select("day_of_week, start_time, end_time")
          .eq("business_id", business.id)
          .in("resource_id", resourceIds)
      : { data: [] as { day_of_week: number; start_time: string; end_time: string }[] };

  return {
    businessId: business.id,
    businessName: business.name,
    slug: business.slug,
    logoUrl: business.logo_url,
    description: business.description,
    timezone: business.timezone,
    locationName: location?.name ?? null,
    address: location?.address ?? null,
    phone: location?.phone ?? null,
    services: (servicesRaw ?? []).map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      durationMinutes: s.duration_minutes,
    })),
    resources: (resourcesRaw ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      title: r.title,
      specialty: r.specialty,
      bio: r.bio,
      photoUrl: r.photo_url,
      qualifications: r.qualifications,
      languages: r.languages,
      areasOfFocus: r.areas_of_focus,
    })),
    resourceServiceLinks: (linksRaw ?? []).map((l) => ({ resourceId: l.resource_id, serviceId: l.service_id })),
    businessHours: deriveBusinessHours(rulesRaw ?? []),
  };
}

/**
 * "Business hours" has no dedicated schema concept anywhere (hours only
 * exist per-resource, in availability_rules) -- rather than inventing a
 * second, independently-editable hours concept that could silently drift
 * from the real per-practitioner schedules, this derives a real, honest
 * summary FROM those same rows: for each day of the week, the earliest
 * open time and latest close time across every active resource. A clinic
 * with only one practitioner shows exactly that practitioner's hours; a
 * clinic with several shows the widest span any one of them covers. This
 * is real data, not a fabricated or hand-entered "business hours" field
 * that could say something no practitioner's schedule actually supports.
 */
export function deriveBusinessHours(rules: { day_of_week: number; start_time: string; end_time: string }[]): BusinessHoursRow[] {
  const byDay = new Map<number, { opens: string; closes: string }>();
  for (const rule of rules) {
    const existing = byDay.get(rule.day_of_week);
    if (!existing) {
      byDay.set(rule.day_of_week, { opens: rule.start_time, closes: rule.end_time });
      continue;
    }
    if (rule.start_time < existing.opens) existing.opens = rule.start_time;
    if (rule.end_time > existing.closes) existing.closes = rule.end_time;
  }
  return DAY_ORDER.filter((day) => byDay.has(day)).map((day) => ({ dayOfWeek: day, ...byDay.get(day)! }));
}
