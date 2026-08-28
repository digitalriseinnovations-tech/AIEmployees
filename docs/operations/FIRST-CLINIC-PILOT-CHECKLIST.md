# First Clinic Pilot Checklist (Founder-Assisted)

A concise, manual checklist for onboarding one real external clinic. Not self-serve — every step below is done by the founder, on the clinic's behalf or alongside them, until self-serve onboarding is a deliberate later project.

## 1. Prospect → demo
- Walk the prospect through the public booking page and (if appropriate) "Ask Appointment AI" using the demo tenant (`*-demo` slug) — never a real clinic's own tenant for a sales demo.

## 2. Pilot agreed
- Confirm verbally/in writing what's included: structured booking + AI receptionist, email confirmations/reminders, owner dashboard. Set expectations per T-012/T-012.1's "what we should not promise" list (no SMS/WhatsApp/phone, no payments, no multi-resource scheduling, no uptime SLA).

## 3. Create the clinic account
- Use the clinic owner's **real** email — sign up through the real production sign-up page (`/sign-up`), not a fake/example address.
- Confirm the owner actually receives and clicks the verification email (see T-012.1's auth fix). If they don't receive it within a few minutes, check spam, then escalate to the founder rather than telling the owner to keep retrying.
- Slug convention: the clinic's real name, no `-demo` suffix (per `docs/operations/PILOT-DATA-SAFETY.md`).

## 4. Configure the clinic
- [ ] Business name, timezone (`Settings`)
- [ ] Location details (`Location & availability timezone`)
- [ ] Public booking page description + logo (`Website`)

## 5. Add services
- [ ] Each real service with accurate name, duration, buffers (`Services`)
- [ ] No clinical/medical claims in service descriptions

## 6. Add practitioners
- [ ] One `resources` row per real practitioner (`Practitioners`), named clearly (e.g. "Dr. Patel — Dentist")
- [ ] Link each practitioner's own login (if they'll use My Schedule) to their resource row

## 7. Add availability
- [ ] Real working hours per practitioner (`Availability`)
- [ ] Sanity-check the public booking page shows only real, intended slots — no leftover demo-config artifacts

## 8. Configure branding
- [ ] Logo uploaded, description written in the clinic's own voice
- [ ] Confirm: custom color theming is **not** supported today — don't promise it

## 9. Verify public booking page
- [ ] Book a real test appointment end-to-end as a patient (use a real inbox you control, not a throwaway) — named practitioner and "Any available", both new- and existing-patient paths
- [ ] Confirm the booking appears correctly in the owner dashboard
- [ ] Reschedule and cancel that test booking to confirm both work

## 10. Test the AI receptionist
- [ ] Run through the same T-011 scenario set (named practitioner / any available / new patient / existing patient / explicit human request / one medical-advice question to confirm safe escalation) against the real clinic tenant before the clinic owner ever sees it

## 11. Verify emails/reminders
- [ ] Confirmation email arrives and looks right (real domain, not `resend.dev`)
- [ ] Reminder cron is running in production (Vercel Cron configured, `CRON_SECRET` set) — confirm at least one real reminder fires for a near-term test booking
- [ ] Reschedule/cancellation emails arrive correctly

## 12. Give the clinic login
- [ ] Delete/clean up any test bookings created during steps 9–11 before handing over (see `PILOT-DATA-SAFETY.md` cleanup procedure) — the owner's dashboard should look real, not cluttered with your test data
- [ ] Send the owner their sign-in URL and remind them to use "Forgot password?" if needed, not to share credentials

## 13. Go live
- [ ] Founder watches the AI Conversations panel daily for the first stretch of the pilot (no automated abuse alerting or error monitoring yet — see T-012's Phase 4/5)
- [ ] Agree a feedback channel with the clinic owner (a phone call, a shared doc, whatever is lightweight) for the first couple of weeks
