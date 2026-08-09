export type CalendarView = "day" | "week" | "month" | "agenda";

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

/** Parses a `YYYY-MM-DD` search-param value; falls back to `now` when missing or invalid. */
export function parseAnchorDate(dateParam: string | undefined, now: Date = new Date()): Date {
  if (!dateParam) return startOfDayUtc(now);
  const parsed = new Date(`${dateParam}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return startOfDayUtc(now);
  return parsed;
}

export function toDateParam(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * The instant range to fetch appointments for. Month uses the calendar
 * month for the query -- grid padding (leading/trailing days from
 * neighbouring months) is a display-only concern handled by the page,
 * not the data range, since those padding days show no appointments by
 * design (a receptionist scanning "August" shouldn't see July bookings).
 */
export function resolveCalendarRange(view: CalendarView, anchor: Date): { from: Date; to: Date } {
  switch (view) {
    case "day":
      return { from: anchor, to: addDays(anchor, 1) };
    case "week": {
      const start = startOfIsoWeekUtc(anchor);
      return { from: start, to: addDays(start, 7) };
    }
    case "month": {
      const start = startOfMonthUtc(anchor);
      const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
      return { from: start, to: next };
    }
    case "agenda":
      return { from: anchor, to: addDays(anchor, 14) };
    default:
      return { from: anchor, to: addDays(anchor, 1) };
  }
}

/** Previous/next anchor date for the view's "step" navigation control. */
export function stepAnchor(view: CalendarView, anchor: Date, direction: 1 | -1): Date {
  switch (view) {
    case "day":
      return addDays(anchor, direction);
    case "week":
      return addDays(anchor, 7 * direction);
    case "month": {
      const start = startOfMonthUtc(anchor);
      return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + direction, 1));
    }
    case "agenda":
      return addDays(anchor, 14 * direction);
    default:
      return anchor;
  }
}

/** Full 6-week (42-day) grid for month view, starting the Monday on/before the 1st. */
export function monthGridDays(anchor: Date): Date[] {
  const start = startOfIsoWeekUtc(startOfMonthUtc(anchor));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function isSameUtcDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth() && a.getUTCDate() === b.getUTCDate()
  );
}
