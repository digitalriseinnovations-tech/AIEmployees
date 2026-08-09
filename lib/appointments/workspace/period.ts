/**
 * Resolves the dashboard's date-range presets to a concrete [from, to)
 * instant range. Pure and injectable (`now` defaults to the real current
 * time but can be overridden for deterministic tests) -- no dependency on
 * anything server-only, safe to import from both Server and Client
 * Components.
 *
 * Weeks are Monday-start (ISO), matching the availability engine's own
 * day_of_week convention being independent of a "week start" concept, but
 * needing a concrete choice here for "this week"/"last week".
 */
export type PeriodPreset = "today" | "yesterday" | "this_week" | "last_week" | "this_month" | "last_month" | "custom";

export type Period = { from: Date; to: Date; label: string };

function startOfDayUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 24 * 60 * 60 * 1000);
}

function startOfIsoWeekUtc(d: Date): Date {
  const day = startOfDayUtc(d);
  const weekday = day.getUTCDay(); // 0=Sun..6=Sat
  const daysSinceMonday = (weekday + 6) % 7;
  return addDays(day, -daysSinceMonday);
}

function startOfMonthUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export function resolvePeriod(
  preset: PeriodPreset,
  custom: { from: string; to: string } | undefined,
  now: Date = new Date(),
): Period {
  const today = startOfDayUtc(now);

  switch (preset) {
    case "today":
      return { from: today, to: addDays(today, 1), label: "Today" };
    case "yesterday":
      return { from: addDays(today, -1), to: today, label: "Yesterday" };
    case "this_week": {
      const start = startOfIsoWeekUtc(now);
      return { from: start, to: addDays(start, 7), label: "This week" };
    }
    case "last_week": {
      const start = addDays(startOfIsoWeekUtc(now), -7);
      return { from: start, to: addDays(start, 7), label: "Last week" };
    }
    case "this_month": {
      const start = startOfMonthUtc(now);
      const nextMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
      return { from: start, to: nextMonth, label: "This month" };
    }
    case "last_month": {
      const thisMonthStart = startOfMonthUtc(now);
      const start = new Date(Date.UTC(thisMonthStart.getUTCFullYear(), thisMonthStart.getUTCMonth() - 1, 1));
      return { from: start, to: thisMonthStart, label: "Last month" };
    }
    case "custom": {
      if (!custom) return resolvePeriod("today", undefined, now);
      const from = startOfDayUtc(new Date(custom.from));
      // Inclusive end date -> exclusive end-of-day boundary.
      const to = addDays(startOfDayUtc(new Date(custom.to)), 1);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
        return resolvePeriod("today", undefined, now);
      }
      return { from, to, label: "Custom range" };
    }
    default:
      return resolvePeriod("today", undefined, now);
  }
}

export const PERIOD_PRESET_LABELS: Record<Exclude<PeriodPreset, "custom">, string> = {
  today: "Today",
  yesterday: "Yesterday",
  this_week: "This week",
  last_week: "Last week",
  this_month: "This month",
  last_month: "Last month",
};
