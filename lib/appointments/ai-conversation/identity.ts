/**
 * The whole mechanism behind T-011's "the AI must not allow someone who
 * merely knows a patient's name to modify a booking" requirement.
 *
 * appointmentId/accessToken are NEVER accepted as a model-supplied tool
 * argument (see tools.ts's header comment) -- they can only ever enter a
 * conversation by being deterministically extracted, by this plain
 * regex, from the patient's OWN message text, before the model is even
 * called for that turn. The model can request "look up my booking"; it
 * cannot supply the identity that authorizes it.
 *
 * MVP scope: recognizes the exact "manage your booking" link every
 * confirmation/reminder email already contains
 * (lib/notifications/dispatch.ts's manageUrl, same shape as
 * app/book/[slug]/manage/[appointmentId]/page.tsx's own route) pasted
 * into the chat. A patient who only remembers their name, or who lost
 * that email, cannot be authenticated this way -- by design, not as an
 * oversight -- and the conversation escalates instead (see
 * lib/ai/escalation.ts).
 */

const MANAGE_LINK_PATTERN = /\/book\/[^/\s]+\/manage\/([0-9a-f-]{36})\?[^\s]*token=([^\s&]+)/i;

export type ExtractedAppointmentIdentity = { appointmentId: string; accessToken: string };

export function extractAppointmentIdentity(messageText: string): ExtractedAppointmentIdentity | null {
  const match = messageText.match(MANAGE_LINK_PATTERN);
  if (!match) return null;
  const [, appointmentId, rawToken] = match;
  try {
    return { appointmentId, accessToken: decodeURIComponent(rawToken) };
  } catch {
    return { appointmentId, accessToken: rawToken };
  }
}
