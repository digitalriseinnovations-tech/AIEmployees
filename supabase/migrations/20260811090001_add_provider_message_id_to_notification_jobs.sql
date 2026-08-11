-- T-010 follow-up fix: the reminder engine's requirements explicitly
-- include "store provider message IDs" -- lib/notifications/email.ts's
-- sendEmail() already returns a real Resend message id on success
-- (SendEmailResult.providerMessageId), but nothing persisted it anywhere;
-- dispatchNotification (lib/notifications/dispatch.ts) discarded it after
-- a successful send. Found during T-010 live verification.

alter table public.notification_jobs
  add column provider_message_id text;

comment on column public.notification_jobs.provider_message_id is
  'The email provider''s (Resend) own message id for a successfully sent job -- set once, at the moment dispatchNotification records status=''sent''. Null for a job that has never successfully sent (pending/failed).';
