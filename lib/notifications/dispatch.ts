import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { sendEmail } from "./email";
import { confirmationEmail, cancellationEmail, rescheduleEmail } from "./templates";

type Client = SupabaseClient<Database>;

/**
 * Sends the real email for one pending notification_jobs row and updates
 * its status accordingly -- 'sent' on success, 'failed' (never a
 * fabricated 'sent') on any failure, including "no provider configured".
 * This is the one place notification_jobs.status ever transitions away
 * from 'pending' (the table was otherwise an outbox-only record with
 * nothing to drain it, per its own T-005 migration comment).
 *
 * Called synchronously, right after each public_* RPC that creates a
 * notification_jobs row succeeds (see
 * lib/appointments/actions/public-booking.ts) -- an immediate send
 * attempt in the same request, not a queue/cron worker. That's the
 * smallest correct model for MVP-scope transactional email (confirmation/
 * reschedule/cancellation); a real background dispatcher only becomes
 * necessary for scheduled reminders, which this task explicitly does not
 * build ("Do not create reminder automation yet").
 */
export async function dispatchNotification(
  supabase: Client,
  notificationJobId: string,
  params: { origin: string },
): Promise<void> {
  const { data: job } = await supabase
    .from("notification_jobs")
    .select("id, business_id, appointment_id, notification_type, recipient_contact_id, status")
    .eq("id", notificationJobId)
    .maybeSingle();
  if (!job || job.status !== "pending") return;

  const fail = async (reason: string) => {
    await supabase
      .from("notification_jobs")
      .update({ status: "failed", attempt_count: 1 })
      .eq("id", job.id);
    console.error(`[notifications] dispatch failed for job ${job.id}: ${reason}`);
  };

  if (!job.recipient_contact_id) return fail("no_recipient_contact");

  const [{ data: appointment }, { data: business }, { data: contact }] = await Promise.all([
    supabase
      .from("appointments")
      .select("starts_at, service_id, resource_id, access_token")
      .eq("id", job.appointment_id)
      .maybeSingle(),
    supabase.from("businesses").select("name, slug, timezone").eq("id", job.business_id).maybeSingle(),
    supabase.from("contacts").select("name, email").eq("id", job.recipient_contact_id).maybeSingle(),
  ]);
  if (!appointment || !business || !contact) return fail("related_row_missing");

  const [{ data: service }, { data: resource }] = await Promise.all([
    supabase.from("services").select("name").eq("id", appointment.service_id).maybeSingle(),
    supabase.from("resources").select("name").eq("id", appointment.resource_id).maybeSingle(),
  ]);
  if (!service || !resource) return fail("related_row_missing");
  if (!contact.email) return fail("recipient_missing_email");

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
        : cancellationEmail(emailParams);

  const result = await sendEmail({ to: contact.email, subject: content.subject, html: content.html, text: content.text });

  if (!result.ok) return fail(result.reason);

  await supabase
    .from("notification_jobs")
    .update({ status: "sent", sent_at: new Date().toISOString(), attempt_count: 1 })
    .eq("id", job.id);
}
