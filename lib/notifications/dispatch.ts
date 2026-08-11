import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { sendEmail } from "./email";
import { confirmationEmail, cancellationEmail, rescheduleEmail, reminderEmail } from "./templates";

type Client = SupabaseClient<Database>;

/**
 * A job that has failed this many times is given up on permanently
 * (status='failed', never picked up by the retry sweep again) rather than
 * retried forever, per T-010's explicit requirement. Chosen to give a
 * transient provider/network blip several chances to clear across
 * multiple cron runs (retryPendingNotifications runs every cron tick)
 * without retrying indefinitely.
 */
const MAX_ATTEMPTS = 5;

const REMINDER_TYPES = new Set(["reminder_24h", "reminder_2h"]);

/**
 * Sends the real email for one pending notification_jobs row and updates
 * its status accordingly. Three outcomes, never a fourth:
 *  - 'sent': a real 2xx from the provider with a message id.
 *  - 'pending' (unchanged status, attempt_count incremented): a failed
 *    attempt that hasn't yet exhausted MAX_ATTEMPTS -- eligible for the
 *    next retryPendingNotifications sweep.
 *  - 'failed' (permanent): either attempt_count has now reached
 *    MAX_ATTEMPTS, or (reminder types only) the appointment is no longer
 *    'confirmed' by the time this ran, so the reminder is no longer
 *    meaningful to send at all (see the module comment on
 *    computeDueReminders for why this can only happen on a delayed
 *    retry, not on first dispatch).
 *
 * Idempotent: a job whose status is not 'pending' when this is called is
 * a no-op, so calling this twice for the same job (e.g. an overlapping
 * cron invocation) never double-sends.
 */
export async function dispatchNotification(
  supabase: Client,
  notificationJobId: string,
  params: { origin: string },
): Promise<void> {
  const { data: job } = await supabase
    .from("notification_jobs")
    .select("id, business_id, appointment_id, notification_type, recipient_contact_id, status, attempt_count")
    .eq("id", notificationJobId)
    .maybeSingle();
  if (!job || job.status !== "pending") return;

  const nextAttemptCount = job.attempt_count + 1;

  const fail = async (reason: string, permanent = false) => {
    const isPermanent = permanent || nextAttemptCount >= MAX_ATTEMPTS;
    await supabase
      .from("notification_jobs")
      .update({ status: isPermanent ? "failed" : "pending", attempt_count: nextAttemptCount })
      .eq("id", job.id);
    console.error(
      `[notifications] dispatch attempt ${nextAttemptCount}/${MAX_ATTEMPTS} failed for job ${job.id} (${isPermanent ? "permanent" : "will retry"}): ${reason}`,
    );
  };

  if (!job.recipient_contact_id) return fail("no_recipient_contact", true);

  if (REMINDER_TYPES.has(job.notification_type)) {
    const { data: appt } = await supabase.from("appointments").select("status").eq("id", job.appointment_id).maybeSingle();
    if (appt?.status !== "confirmed") {
      // The appointment was cancelled (or otherwise left 'confirmed')
      // between when this reminder was created and this dispatch attempt
      // -- only possible on a delayed retry, since reminders are
      // dispatched synchronously right after creation on the happy path.
      // A stale reminder is never worth sending, so this is permanent,
      // not retryable.
      return fail("appointment_no_longer_confirmed", true);
    }
  }

  const [{ data: appointment }, { data: business }, { data: contact }] = await Promise.all([
    supabase
      .from("appointments")
      .select("starts_at, service_id, resource_id, access_token")
      .eq("id", job.appointment_id)
      .maybeSingle(),
    supabase.from("businesses").select("name, slug, timezone").eq("id", job.business_id).maybeSingle(),
    supabase.from("contacts").select("name, email").eq("id", job.recipient_contact_id).maybeSingle(),
  ]);
  if (!appointment || !business || !contact) return fail("related_row_missing", true);

  const [{ data: service }, { data: resource }] = await Promise.all([
    supabase.from("services").select("name").eq("id", appointment.service_id).maybeSingle(),
    supabase.from("resources").select("name").eq("id", appointment.resource_id).maybeSingle(),
  ]);
  if (!service || !resource) return fail("related_row_missing", true);
  if (!contact.email) return fail("recipient_missing_email", true);

  const manageUrl = `${params.origin}/book/${business.slug}/manage/${job.appointment_id}?token=${appointment.access_token ?? ""}`;
  const emailParams = {
    businessName: business.name,
    serviceName: service.name,
    resourceName: resource.name,
    startsAt: appointment.starts_at,
    timezone: business.timezone,
    manageUrl,
  };

  const content =
    job.notification_type === "confirmation"
      ? confirmationEmail(emailParams)
      : job.notification_type === "reschedule"
        ? rescheduleEmail(emailParams)
        : job.notification_type === "reminder_24h"
          ? reminderEmail({ ...emailParams, hoursBefore: 24 })
          : job.notification_type === "reminder_2h"
            ? reminderEmail({ ...emailParams, hoursBefore: 2 })
            : cancellationEmail(emailParams);

  const result = await sendEmail({ to: contact.email, subject: content.subject, html: content.html, text: content.text });

  if (!result.ok) return fail(result.reason);

  await supabase
    .from("notification_jobs")
    .update({
      status: "sent",
      sent_at: new Date().toISOString(),
      attempt_count: nextAttemptCount,
      provider_message_id: result.providerMessageId,
    })
    .eq("id", job.id);
}

/**
 * The retry sweep: finds every business-wide 'pending' job whose
 * attempt_count is already > 0 (i.e. it was already attempted at least
 * once and failed, as opposed to a brand-new job about to get its first
 * attempt through the normal synchronous dispatch call) and re-attempts
 * each. A job that has never been attempted (attempt_count = 0) is left
 * alone here -- it is either mid-flight in its own synchronous dispatch
 * call right now, or (for a freshly-created reminder) about to be
 * dispatched by the same worker run that just created it.
 */
export async function retryPendingNotifications(supabase: Client, params: { origin: string; limit?: number }): Promise<number> {
  const { data: jobs } = await supabase
    .from("notification_jobs")
    .select("id")
    .eq("status", "pending")
    .gt("attempt_count", 0)
    .order("created_at")
    .limit(params.limit ?? 50);

  for (const job of jobs ?? []) {
    await dispatchNotification(supabase, job.id, { origin: params.origin });
  }
  return jobs?.length ?? 0;
}
