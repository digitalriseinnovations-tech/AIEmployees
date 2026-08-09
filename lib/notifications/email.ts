import "server-only";
import { getResendEnv } from "@/lib/env";

export type SendEmailResult = { ok: true; providerMessageId: string } | { ok: false; reason: string };

/**
 * Thin fetch-based Resend client -- no SDK dependency, matching this
 * codebase's minimal-dependency discipline (the only "real" runtime
 * dependency beyond the framework itself is zod). Resend's HTTP API is a
 * single POST with a bearer token; wrapping it in an SDK for three simple
 * transactional emails would be more surface area than it's worth.
 *
 * Never throws: every failure mode (no key configured, network error,
 * non-2xx response) resolves to { ok: false, reason }, so a caller
 * (lib/notifications/dispatch.ts) can update notification_jobs.status
 * accordingly without a try/catch at every call site.
 */
export async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendEmailResult> {
  const env = getResendEnv();
  if (!env) return { ok: false, reason: "email_not_configured" };

  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.RESEND_FROM_EMAIL,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });
  } catch {
    return { ok: false, reason: "network_error" };
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    return { ok: false, reason: `resend_http_${response.status}: ${body.slice(0, 200)}` };
  }

  const body = (await response.json().catch(() => null)) as { id?: string } | null;
  if (!body?.id) return { ok: false, reason: "resend_missing_message_id" };

  return { ok: true, providerMessageId: body.id };
}
