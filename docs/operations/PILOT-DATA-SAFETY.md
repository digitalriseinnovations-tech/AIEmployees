# Pilot Data Safety

Operational rules for handling demo and real pilot-clinic data safely while Appointment AI runs on a single shared Supabase project (see T-012's demo-vs-pilot recommendation for why one project is currently correct, and when to revisit that). This is not an admin platform — it's a small set of naming and handling conventions everyone touching this environment follows.

## 1. Tenant naming convention

**Demo tenants** (internal use, sales demos, testing): slug ends in `-demo`, e.g. `riverside-physio-demo`. Business name should visibly say "Demo" or reference a fictional clinic, e.g. "Riverside Physiotherapy (T-011 Demo)".

**Real pilot tenants** (an actual clinic, even founder-assisted): slug is the clinic's own real name or an agreed short form, e.g. `sunrise-dental`. No `-demo` suffix, ever. Business name is the clinic's real name.

Before onboarding any real clinic, confirm its slug does **not** end in `-demo` and does not collide with an existing demo tenant's naming pattern.

## 2. Demo data rules

- Every demo tenant uses fake/example data only: fictional patient names (e.g. "Test Patient", "Jane Demo"), `@example.test` or similar clearly-fake email domains, fake phone numbers.
- **No real patient data is ever entered into a `-demo` tenant.** If a real person's information is accidentally entered during a demo walkthrough, delete that contact/appointment row immediately (service-role access only — see §6) rather than leaving it.
- Demo appointments are identified by: their tenant's `-demo` slug (primary signal), and contact emails matching `@example.test`. There is no separate `is_demo` column — tenant-level separation via `business_id` is the actual isolation boundary (RLS-enforced), not a row-level flag.

## 3. Real pilot data rules

- A real pilot tenant may contain real patient names, emails, and phone numbers from day one. Treat every row in a real tenant as real personal data from the moment the tenant is created, even before the first real booking.
- Booking notes (`appointments.notes`) are explicitly non-clinical per the booking form's own label — never enter medical/clinical detail there, demo or real.
- AI Receptionist conversation transcripts (`ai_conversations` / `ai_conversation_messages`) for a real tenant are real patient conversations. They're visible only to that tenant's authenticated owner/admin members (RLS-scoped), same as every other tenant-owned table.

## 4. Migration procedure

Standard Supabase CLI flow, unchanged by this document: write a migration under `supabase/migrations/`, review it, apply with `supabase db push` (or the project's existing applied-migration process) against the linked project. No separate migration path for demo vs. pilot tenants — they share one schema in one project. Never hand-edit a demo or pilot tenant's data by hand-writing SQL outside a reviewed migration or an explicit, logged one-off admin action (§6).

## 5. Backup expectation

Supabase's own automatic backups (daily, per the project's plan tier) are the current backup mechanism — no separate custom backup process exists for this project. Before the first real pilot clinic goes live, confirm the connected Supabase project's plan tier includes daily backups with a retention window you're comfortable with (the free tier's backup retention is short); upgrading tiers is a manual Supabase dashboard action, not something this codebase automates.

## 6. Who can access service-role secrets

`SUPABASE_SERVICE_ROLE_KEY` bypasses RLS entirely and can read/write any tenant's data. It is:
- Never exposed to the browser (confirmed by `scripts/check-no-secrets-in-bundle.mjs`, run as part of every deployment's quality gates).
- Held only in `.env.local` (gitignored) locally and as a Vercel encrypted environment variable in production.
- Used only by server-only code paths: the public booking actions (no user session to scope RLS to), the cron reminder route, and test/admin scripts.

Anyone with access to the Vercel project's environment variables or the Supabase project's dashboard can effectively read any tenant's data. Keep that list as small as possible and treat it the same as production database credentials — because it is one.

## 7. What should never be logged

- Full AI conversation message content (patient-facing chat text) — log conversation IDs, turn counts, and error codes, never the message body.
- Appointment `notes` field content.
- `access_token` values (the secure manage-link token) — never log a full manage URL; if a URL must appear in a log for debugging, redact the `token=` query parameter first.
- Contact email/phone/name in bulk (an individual error message referencing "booking failed for appointment `<id>`" is fine; a log dump of a contacts table query result is not).
- Any secret env var value (`SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `RESEND_API_KEY`, `CRON_SECRET`).

This applies to application `console.error`/`console.log` calls and to whatever error-monitoring tool is eventually wired up (see T-012 Phase 4 — Sentry evaluation, not yet implemented).

## 8. Cleanup procedure

To remove a demo tenant's accumulated test data (e.g. before a sales demo, or periodically): delete via the service-role client, scoped by `business_id`, working outward from the tenant's own `businesses` row — cascading deletes (`on delete cascade`, already the schema's default for tenant-owned tables) remove dependent appointments/contacts/conversations automatically. Never delete across tenants in one operation, and never delete a real pilot tenant's data without the clinic owner's explicit request.
