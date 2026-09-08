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
- [ ] Owner account verified (signup email clicked, real sign-in works)
- [ ] Business name, timezone correct (`Settings`) — clinic has explicitly confirmed these are right, not just filled in
- [ ] Location details correct (`Location & availability timezone`)
- [ ] Clinic data approved by the clinic (not just entered by you)

## 5. Add services
- [ ] Each real service with accurate name approved by the clinic
- [ ] Each service's duration approved by the clinic (`Services`)
- [ ] No clinical/medical claims in service descriptions

## 6. Add practitioners
- [ ] One `resources` row per real practitioner (`Practitioners`), named clearly (e.g. "Dr. Patel — Dentist"), approved by the clinic
- [ ] Practitioner photos uploaded (via the real upload pipeline — `practitioner-photos` Storage, never a pasted external URL) and approved by the clinic
- [ ] Link each practitioner's own login (if they'll use My Schedule) to their resource row
- [ ] Practitioner/service mappings approved — each practitioner connected to exactly the services they actually perform

## 7. Add availability
- [ ] Real working hours per practitioner (`Availability`), approved by the clinic
- [ ] Sanity-check the public booking page shows only real, intended slots — no leftover demo-config artifacts

## 8. Configure branding
- [ ] Logo uploaded, description written in the clinic's own voice
- [ ] Confirm: custom color theming is **not** supported today — don't promise it

## 9. Test the booking URL and AI URL
- [ ] Booking URL tested: copy it from `Public Booking` in the sidebar, open it in a private/incognito window, confirm it loads correctly
- [ ] AI Receptionist URL tested the same way

## 10. Test structured booking
- [ ] Book a real test appointment end-to-end as a patient (use a real inbox you control, not a throwaway) — named practitioner and "Any available", both new- and existing-patient paths
- [ ] Confirm the booking appears correctly in the owner dashboard
- [ ] Reschedule tested
- [ ] Cancellation tested

## 11. Test the AI receptionist
- [ ] Run through the same T-011 scenario set (named practitioner / any available / new patient / existing patient / explicit human request / one medical-advice question to confirm safe escalation) against the real clinic tenant before the clinic owner ever sees it
- [ ] AI booking confirmed to produce a real database row, not just a plausible-sounding reply

## 12. Verify emails/reminders
- [ ] Confirmation email tested — arrives and looks right (real verified domain, not `resend.dev`)
- [ ] Reminder tested — Vercel Cron is running in production (`vercel.json`, `CRON_SECRET` set) — confirm at least one real reminder fires for a near-term test booking
- [ ] Reschedule/cancellation emails tested and arrive correctly

## 13. Practitioner login tested
- [ ] Sign in as the linked practitioner account, confirm My Schedule shows only their own appointments with correct role restrictions

## 14. Analytics reviewed
- [ ] Owner dashboard analytics reviewed with the clinic (or by you, before handoff) — today/this week/this month views, no fabricated numbers, matches what was actually booked during testing

## 15. Give the clinic login
- [ ] Delete/clean up any test bookings created during steps 9–14 before handing over (see `PILOT-DATA-SAFETY.md` cleanup procedure) — the owner's dashboard should look real, not cluttered with your test data
- [ ] Send the owner their sign-in URL and remind them to use "Forgot password?" if needed, not to share credentials

## 16. Clinic explicitly approves going live
- [ ] The clinic owner has explicitly said yes, go live — not assumed from silence
- [ ] Founder watches the AI Conversations panel daily for the first stretch of the pilot (no automated abuse alerting or error monitoring yet — see T-012's Phase 4/5, reassessed T-014 Phase 14)
- [ ] Agree a feedback channel with the clinic owner (a phone call, a shared doc, whatever is lightweight) for the first couple of weeks
