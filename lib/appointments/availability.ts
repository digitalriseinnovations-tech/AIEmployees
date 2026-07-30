import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

export type AvailableSlot = {
  resourceId: string;
  startsAt: string;
  endsAt: string;
};

/**
 * Minimum-notice and booking-horizon defaults, matching
 * docs/appointment-ai/05-AVAILABILITY-ENGINE.md's stated defaults.
 *
 * These are hard-coded constants for T-006, not read from any real
 * per-business configuration -- `employee_assignments`/`employee_definitions`
 * (where docs/appointment-ai/03-DATA-MODEL.md designed this configuration
 * to live) do not exist anywhere in this repository yet. Flagged here
 * rather than silently assumed; building those tables is its own task.
 */
const DEFAULT_MINIMUM_NOTICE_HOURS = 2;
const DEFAULT_BOOKING_HORIZON_DAYS = 60;

/** Candidate slot-start grid, per docs/appointment-ai/05-AVAILABILITY-ENGINE.md's MVP default. */
const SLOT_GRID_MINUTES = 15;

type OccupyingStatus = "held" | "confirmed" | "reschedule_requested" | "cancellation_requested";
const OCCUPYING_STATUSES: OccupyingStatus[] = [
  "held",
  "confirmed",
  "reschedule_requested",
  "cancellation_requested",
];

type Interval = { start: number; end: number }; // epoch ms

export type ComputeAvailableSlotsParams = {
  businessId: string;
  serviceId: string;
  /** Omit for "any available" -- every resource capable of the service is considered. */
  resourceId?: string;
  dateFrom: Date;
  dateTo: Date;
  minimumNoticeHours?: number;
  bookingHorizonDays?: number;
  /** Injectable for deterministic tests; defaults to the real current time. */
  now?: Date;
};

/**
 * Computes real, open time slots for a service across one or more
 * resources, per docs/appointment-ai/05-AVAILABILITY-ENGINE.md's slot
 * generation algorithm: for each qualifying resource, take its weekly
 * availability_rules, subtract/add availability_overrides, subtract
 * occupying appointments (expanded by the service's buffers), walk the
 * remainder on a 15-minute grid, and filter by minimum notice and booking
 * horizon.
 *
 * Read-only and best-effort: the caller (hold_appointment_slot) is the
 * actual race-safety guarantee, via the exclusion constraint. This
 * function's job is only to offer plausible candidates.
 */
export async function computeAvailableSlots(
  supabase: Client,
  params: ComputeAvailableSlotsParams,
): Promise<AvailableSlot[]> {
  const now = params.now ?? new Date();
  const minimumNoticeHours = params.minimumNoticeHours ?? DEFAULT_MINIMUM_NOTICE_HOURS;
  const bookingHorizonDays = params.bookingHorizonDays ?? DEFAULT_BOOKING_HORIZON_DAYS;

  const earliestStart = now.getTime() + minimumNoticeHours * 60 * 60 * 1000;
  const horizonEnd = now.getTime() + bookingHorizonDays * 24 * 60 * 60 * 1000;
  const rangeStart = Math.max(params.dateFrom.getTime(), earliestStart);
  const rangeEnd = Math.min(params.dateTo.getTime(), horizonEnd);
  if (rangeStart >= rangeEnd) return [];

  const { data: service, error: serviceError } = await supabase
    .from("services")
    .select("id, business_id, location_id, duration_minutes, buffer_before_minutes, buffer_after_minutes, is_active")
    .eq("id", params.serviceId)
    .eq("business_id", params.businessId)
    .maybeSingle();
  if (serviceError || !service || !service.is_active) return [];

  const { data: location, error: locationError } = await supabase
    .from("locations")
    .select("id, timezone")
    .eq("id", service.location_id)
    .maybeSingle();
  if (locationError || !location) return [];

  let candidateResourceIds: string[];
  if (params.resourceId) {
    const { data: link } = await supabase
      .from("resource_services")
      .select("resource_id")
      .eq("business_id", params.businessId)
      .eq("service_id", params.serviceId)
      .eq("resource_id", params.resourceId)
      .maybeSingle();
    candidateResourceIds = link ? [params.resourceId] : [];
  } else {
    const { data: links } = await supabase
      .from("resource_services")
      .select("resource_id")
      .eq("business_id", params.businessId)
      .eq("service_id", params.serviceId);
    candidateResourceIds = (links ?? []).map((l) => l.resource_id);
  }
  if (candidateResourceIds.length === 0) return [];

  const { data: activeResources } = await supabase
    .from("resources")
    .select("id")
    .in("id", candidateResourceIds)
    .eq("is_active", true);
  candidateResourceIds = (activeResources ?? []).map((r) => r.id);
  if (candidateResourceIds.length === 0) return [];

  const { data: rules } = await supabase
    .from("availability_rules")
    .select("resource_id, day_of_week, start_time, end_time")
    .in("resource_id", candidateResourceIds);

  const { data: overrides } = await supabase
    .from("availability_overrides")
    .select("resource_id, override_type, starts_at, ends_at")
    .in("resource_id", candidateResourceIds)
    .lte("starts_at", new Date(rangeEnd).toISOString())
    .gte("ends_at", new Date(rangeStart).toISOString());

  const { data: occupyingRaw } = await supabase
    .from("appointments")
    .select("resource_id, starts_at, ends_at, status, held_until")
    .in("resource_id", candidateResourceIds)
    .in("status", OCCUPYING_STATUSES)
    .lte("starts_at", new Date(rangeEnd).toISOString())
    .gte("ends_at", new Date(rangeStart).toISOString());

  // A 'held' row past its own held_until is stale -- the write-path trigger
  // only self-heals at write time (docs/appointment-ai/05-AVAILABILITY-ENGINE.md
  // / the T-005 report's flagged read-path risk), so this read path must
  // filter it out explicitly rather than assume it's already gone.
  const occupying = (occupyingRaw ?? []).filter(
    (row) => row.status !== "held" || (row.held_until !== null && new Date(row.held_until) >= now),
  );

  const slots: AvailableSlot[] = [];
  const durationMs = service.duration_minutes * 60 * 1000;
  const bufferBeforeMs = service.buffer_before_minutes * 60 * 1000;
  const bufferAfterMs = service.buffer_after_minutes * 60 * 1000;
  const gridMs = SLOT_GRID_MINUTES * 60 * 1000;

  for (const resourceId of candidateResourceIds) {
    const resourceRules = (rules ?? []).filter((r) => r.resource_id === resourceId);
    const resourceOverrides = (overrides ?? []).filter((o) => o.resource_id === resourceId);
    const resourceOccupying = occupying.filter((o) => o.resource_id === resourceId);

    for (
      let dayStart = startOfDayUtcMs(rangeStart);
      dayStart < rangeEnd;
      dayStart += 24 * 60 * 60 * 1000
    ) {
      const dateStr = new Date(dayStart).toISOString().slice(0, 10);
      const dayOfWeek = zonedDayOfWeek(dateStr, location.timezone);

      let open: Interval[] = resourceRules
        .filter((r) => r.day_of_week === dayOfWeek)
        .map((r) => ({
          start: zonedTimeToUtcMs(dateStr, r.start_time, location.timezone),
          end: zonedTimeToUtcMs(dateStr, r.end_time, location.timezone),
        }));

      for (const override of resourceOverrides) {
        const overrideInterval: Interval = {
          start: new Date(override.starts_at).getTime(),
          end: new Date(override.ends_at).getTime(),
        };
        if (override.override_type === "blocked") {
          open = subtractInterval(open, overrideInterval);
        } else {
          open = mergeInterval(open, overrideInterval);
        }
      }

      for (const appt of resourceOccupying) {
        const occupied: Interval = {
          start: new Date(appt.starts_at).getTime() - bufferBeforeMs,
          end: new Date(appt.ends_at).getTime() + bufferAfterMs,
        };
        open = subtractInterval(open, occupied);
      }

      for (const window of open) {
        for (
          let slotStart = ceilToGrid(Math.max(window.start, rangeStart), gridMs);
          slotStart + durationMs <= window.end;
          slotStart += gridMs
        ) {
          if (slotStart < rangeStart || slotStart > rangeEnd) continue;
          slots.push({
            resourceId,
            startsAt: new Date(slotStart).toISOString(),
            endsAt: new Date(slotStart + durationMs).toISOString(),
          });
        }
      }
    }
  }

  slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.resourceId.localeCompare(b.resourceId));
  return slots;
}

function startOfDayUtcMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function ceilToGrid(ms: number, gridMs: number): number {
  return Math.ceil(ms / gridMs) * gridMs;
}

function subtractInterval(intervals: Interval[], remove: Interval): Interval[] {
  const result: Interval[] = [];
  for (const iv of intervals) {
    if (remove.end <= iv.start || remove.start >= iv.end) {
      result.push(iv);
      continue;
    }
    if (remove.start > iv.start) result.push({ start: iv.start, end: Math.min(remove.start, iv.end) });
    if (remove.end < iv.end) result.push({ start: Math.max(remove.end, iv.start), end: iv.end });
  }
  return result;
}

function mergeInterval(intervals: Interval[], add: Interval): Interval[] {
  return [...intervals, add];
}

/**
 * Resolves the IANA-timezone-relative day-of-week (0=Sunday..6=Saturday,
 * matching availability_rules.day_of_week) for a given calendar date
 * string, in the given timezone.
 */
function zonedDayOfWeek(dateStr: string, timeZone: string): number {
  const noonUtc = new Date(`${dateStr}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(noonUtc);
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[weekday] ?? new Date(noonUtc).getUTCDay();
}

/**
 * Converts a local wall-clock time (date + "HH:MM" or "HH:MM:SS") in a
 * given IANA timezone to the correct UTC instant (epoch ms), DST-aware.
 * Standard single-pass technique: guess the instant assuming UTC, read
 * back what that instant's wall-clock looks like in the target zone via
 * Intl, and correct by the difference -- accurate everywhere except
 * within the (at most one hour, twice a year) DST transition window
 * itself, which docs/appointment-ai/05-AVAILABILITY-ENGINE.md defers to
 * "the IANA timezone database's standard resolution behavior," not a
 * bespoke rule.
 */
function zonedTimeToUtcMs(dateStr: string, timeStr: string, timeZone: string): number {
  const normalizedTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  const naiveUtcMs = Date.parse(`${dateStr}T${normalizedTime}Z`);
  const offsetMinutes = timeZoneOffsetMinutes(new Date(naiveUtcMs), timeZone);
  return naiveUtcMs - offsetMinutes * 60 * 1000;
}

function timeZoneOffsetMinutes(instant: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = Object.fromEntries(dtf.formatToParts(instant).map((p) => [p.type, p.value]));
  const asUtcMs = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return (asUtcMs - instant.getTime()) / (60 * 1000);
}
