import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { dispatchNotification, retryPendingNotifications } from "@/lib/notifications/dispatch";

type Client = SupabaseClient<Database>;

export type ReminderType = "reminder_24h" | "reminder_2h";

/**
 * The reminder engine's correctness rests on one design choice: reminders
 * are computed FRESH, every worker run, from each appointment's CURRENT
 * status/starts_at -- never pre-scheduled at booking/confirm time. This is
 * what makes both of T-010's explicit requirements true with no separate
 * invalidation code path:
 *
 *  - "Cancellation must automatically cancel future reminders": a
 *    cancelled appointment fails the `status = 'confirmed'` filter below
 *    and is simply never considered again, on every subsequent run.
 *  - "Reschedule must automatically update reminder timing": handled by
 *    the "still relevant" check below, not by the status filter (a
 *    rescheduled appointment is still 'confirmed'). A reminder job only
 *    counts as "already handling this appointment" if it was created AT
 *    OR AFTER the appointment's own `updated_at` -- and `updated_at` is
 *    bumped by the existing `set_updated_at` trigger on every write,
 *    including a reschedule's final UPDATE. So a reminder sent for the
 *    OLD time (created BEFORE the reschedule) stops counting the moment
 *    the reschedule commits, and a fresh reminder becomes eligible for
 *    the NEW time -- with no reschedule-specific code here at all.
 *
 * Due-window definition (2h checked first; 24h explicitly excludes it):
 *   reminder_2h  due when   0h  <  (starts_at - now) <= 2h
 *   reminder_24h due when   2h  <  (starts_at - now) <= 24h
 * A same-day, last-minute booking (made e.g. 90 minutes before the
 * appointment) is therefore only ever offered its 2h reminder, never both
 * back-to-back -- the 24h window has already closed for it by the time it
 * exists at all.
 */
const REMINDER_WINDOWS: { type: ReminderType; maxHoursBefore: number; minHoursBefore: number }[] = [
  { type: "reminder_2h", maxHoursBefore: 2, minHoursBefore: 0 },
  { type: "reminder_24h", maxHoursBefore: 24, minHoursBefore: 2 },
];

type DueReminder = { appointmentId: string; businessId: string; contactId: string; notificationType: ReminderType };

/**
 * Read-only: which (appointment, reminder type) pairs are due right now
 * and have no still-relevant notification_jobs row already covering them
 * (see the module comment above for what "still relevant" means and why
 * it's not simply "any row exists"). Running this, or the worker built on
 * it, any number of times back-to-back never creates a second row for
 * the same still-current appointment time.
 */
export async function computeDueReminders(supabase: Client, now: Date = new Date()): Promise<DueReminder[]> {
  const horizonMs = now.getTime() + 24 * 60 * 60 * 1000;
  const { data: appointments } = await supabase
    .from("appointments")
    .select("id, business_id, contact_id, starts_at, updated_at")
    .eq("status", "confirmed")
    .gt("starts_at", now.toISOString())
    .lte("starts_at", new Date(horizonMs).toISOString());

  const candidates = (appointments ?? []).filter(
    (a): a is typeof a & { contact_id: string } => a.contact_id !== null,
  );
  if (candidates.length === 0) return [];

  const due: DueReminder[] = [];
  const updatedAtByAppointment = new Map<string, string>();
  for (const appointment of candidates) {
    updatedAtByAppointment.set(appointment.id, appointment.updated_at);
    const hoursUntil = (new Date(appointment.starts_at).getTime() - now.getTime()) / (60 * 60 * 1000);
    const window = REMINDER_WINDOWS.find((w) => hoursUntil > w.minHoursBefore && hoursUntil <= w.maxHoursBefore);
    if (!window) continue;
    due.push({
      appointmentId: appointment.id,
      businessId: appointment.business_id,
      contactId: appointment.contact_id,
      notificationType: window.type,
    });
  }
  if (due.length === 0) return [];

  const { data: existingJobs } = await supabase
    .from("notification_jobs")
    .select("appointment_id, notification_type, created_at")
    .in(
      "appointment_id",
      due.map((d) => d.appointmentId),
    )
    .in("notification_type", ["reminder_24h", "reminder_2h"]);

  const stillRelevantKeys = new Set(
    (existingJobs ?? [])
      .filter((j) => {
        const updatedAt = updatedAtByAppointment.get(j.appointment_id);
        return !updatedAt || j.created_at >= updatedAt;
      })
      .map((j) => `${j.appointment_id}:${j.notification_type}`),
  );

  return due.filter((d) => !stillRelevantKeys.has(`${d.appointmentId}:${d.notificationType}`));
}

export type ReminderWorkerResult = { created: number; dispatched: number; retried: number };

/**
 * The full worker run: create+dispatch every newly-due reminder, then
 * sweep and retry any previously-failed-but-not-yet-exhausted job
 * (business-wide, any notification_type -- see retryPendingNotifications).
 * Intended to be invoked periodically (app/api/cron/reminders/route.ts),
 * but is a plain function here so it is independently testable and does
 * not itself know anything about HTTP or cron scheduling.
 *
 * Accepted MVP limitation: if two worker invocations genuinely overlap in
 * time (not expected under normal cron scheduling, where one run
 * completes long before the next is due), both could compute the same
 * reminder as due and both insert a row, sending a duplicate email. A
 * true distributed lock was judged disproportionate to this risk for an
 * MVP cron job; see the T-010 report.
 */
export async function runReminderWorker(supabase: Client, params: { now?: Date; origin: string }): Promise<ReminderWorkerResult> {
  const now = params.now ?? new Date();
  const due = await computeDueReminders(supabase, now);

  let created = 0;
  let dispatched = 0;
  for (const item of due) {
    const { data: inserted, error } = await supabase
      .from("notification_jobs")
      .insert({
        business_id: item.businessId,
        appointment_id: item.appointmentId,
        notification_type: item.notificationType,
        channel: "email",
        recipient_contact_id: item.contactId,
        correlation_id: crypto.randomUUID(),
      })
      .select("id")
      .single();
    if (error || !inserted) continue;
    created += 1;
    await dispatchNotification(supabase, inserted.id, { origin: params.origin });
    dispatched += 1;
  }

  const retried = await retryPendingNotifications(supabase, { origin: params.origin });

  return { created, dispatched, retried };
}
