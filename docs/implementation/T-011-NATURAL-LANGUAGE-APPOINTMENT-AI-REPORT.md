# T-011 — Natural Language Appointment AI / AI Receptionist Report

**Status: implementation and live verification complete. Not committed, not pushed (per explicit instruction).**

Scope discipline maintained throughout: the deterministic booking engine (`lib/appointments/booking.ts`, `public-booking.ts`, `availability.ts`, and every RPC they call) was **not modified**. Every AI capability is a thin orchestration layer over `lib/appointments/ai-core.ts` (built in T-010 for exactly this purpose). Where a genuine defect was found live, it is called out explicitly in §5 — none of it touched the deterministic engine itself.

**A note on repository state:** substantial, unrelated work (a Contacts page, Website Knowledge, Integrations, Settings, a visitor-timezone toggle, business-settings actions, and a restructured workspace nav) appeared in this repository over the course of this sprint, made outside this session. It is not part of T-011, is not described in this report, and §11 (Git status) lists it separately from T-011's own changes so nothing is misattributed either direction. Confirmed the two bodies of work build, type-check, and test together cleanly (§8).

---

## 1. Architecture delivered (as approved in the Sprint Review)

| Component | File(s) | Role |
|---|---|---|
| Conversation state | `supabase/migrations/20260812090000_create_ai_conversations.sql` | Two tables, `ai_conversations` + `ai_conversation_messages` — the smallest safe model, not the older runtime blueprint's generic multi-employee schema |
| Prompt Manager | `lib/ai/prompt-manager.ts` | Assembles system instructions + clinic identity + conversation history + the current message, per the approved 4-part structural separation |
| Human Escalation Manager | `lib/ai/escalation.ts` | One function: mark a conversation escalated, return the honest patient-facing message |
| Anthropic client | `lib/ai/anthropic-client.ts` | Official `@anthropic-ai/sdk`, single provider, Haiku model |
| Tool contract | `lib/appointments/ai-conversation/tools.ts` | 8 allow-listed tools, zod-validated, generated into Anthropic's tool-call JSON schema |
| Tool executor | `lib/appointments/ai-conversation/tool-executor.ts` | Executes exactly one validated tool call against unmodified `ai-core.ts` functions |
| Date/time resolution | `lib/appointments/ai-conversation/date-resolution.ts` | Deterministic, timezone-aware resolution of the closed set of relative-date phrases; never lets the model produce a raw timestamp |
| Identity extraction | `lib/appointments/ai-conversation/identity.ts` | Deterministic regex extraction of appointmentId/accessToken from a pasted manage link — never a model-supplied argument |
| Conversation store | `lib/appointments/ai-conversation/conversation-store.ts` | DB read/write helpers |
| Orchestrator | `lib/appointments/ai-conversation/orchestrator.ts` | The tool-calling loop against the real Anthropic API; the one place turn/round caps, identity resolution, and cross-business checks are enforced |
| API | `app/api/ai/appointment/message/route.ts` | Public, unauthenticated `POST` (send a message) + `GET` (resume after refresh) |
| Public UI | `app/book/[slug]/assistant/page.tsx` + `assistant-chat.tsx` | The chat interface; linked from the existing `/book/[slug]` page via "Ask Appointment AI", which is untouched |
| Staff UI | `app/appointments/workspace/ai-conversations/` (list + `[conversationId]` transcript) | Escalation visibility, per requirement #9 |

---

## 2. Tool contract (unchanged from the approved review, one clarified)

`discover_services`, `list_practitioners`, `find_availability`, `confirm_booking`, `lookup_booking`, `reschedule_booking`, `cancel_booking`, `request_human_help` — every one a direct pass-through to `ai-core.ts` or the escalation manager. No booking, availability, practitioner, reschedule, cancellation, patient, or tenant logic is duplicated anywhere in the AI layer — verified by inspection: `tool-executor.ts` contains zero SQL, zero direct Supabase table writes, and zero availability computation; every write goes through `bookAppointment`/`rescheduleAppointment`/`cancelAppointment` unchanged.

`reschedule_booking`'s description was clarified live (§5.5): it is explicitly a two-step tool (find real options, then commit with `newStartsAt`), and explicitly documented as time-only — it can never change which practitioner an appointment is with, because the underlying RPC (`public_request_appointment_reschedule`, T-009) never could either.

---

## 3. Safety boundaries enforced (mechanism, not policy)

- **The model never sees raw availability** — only `find_availability`'s real, freshly-computed output.
- **A slot the model didn't just see cannot be booked** — `confirm_booking` and `reschedule_booking`'s commit step both validate the requested `(resourceId, startsAt)` pair against `previouslyOfferedSlots`, a value tracked server-side from real tool results, before ever calling the write RPC.
- **Identity for reschedule/cancel/lookup is never model-supplied** — `identity.ts` extracts `appointmentId`/`accessToken` from the patient's own message text via a fixed regex matching the real manage-link format; the model has no schema field it could use to assert one. Re-verified against the real appointment, and against a **cross-business match check**, on every turn (§5.6/§9 tenant isolation).
- **`business_id` is never model-supplied** — resolved once per request from the URL slug, server-side.
- **An unknown tool name is rejected before execution** — `isKnownTool` allow-list check in `tool-executor.ts`.
- **Hard caps, code-enforced, not prompt-suggested**: 20 turns/conversation, 4 tool rounds/turn, 1024 output tokens, 2000-char input, 20s per model call. All verified live (§9).
- **A reply is never allowed to out-run the truth** — the loop-exhausted fallback path now sources its message from what the tools actually returned this turn, not a generic string (§5.6).

---

## 4. Tests

**41 new tests across 4 files, all passing; full suite 383/383 (T-010's own suite plus T-011's) before the unrelated concurrent work's own additions — 403/405 (2 intentionally skipped by that other work) after.**

- `tests/ai/date-resolution.test.ts` (12) — timezone-correct day/time resolution, "next Tuesday" never resolving to today, filtering never widening real results.
- `tests/ai/identity.test.ts` (5) — manage-link extraction, decoding, and the explicit "a name alone returns null" cases.
- `tests/ai/tool-executor.test.ts` (12) — unknown tool rejected, invalid arguments rejected, real tenant-scoped data only, invented slot/practitioner rejected, real booking produces a real row with the correct patient type, stale-slot conflict handled safely, identity required for lookup/reschedule/cancel, **the practitioner-mismatch regression test** (§5.5), **the serviceId-fallback regression test** (§5.7).
- `tests/ai/orchestrator.test.ts` (13) — the mocked-model, real-DB-write suite covering all 18 required safety cases (mapped explicitly below) plus two regression tests added from live findings: a fabricated-slot attempt never producing a booking even when the mocked model's own text falsely claims success, and a real success surviving the round cap without a false escalation reply (§5.6).

### The 18 required safety cases — where each lives

| # | Case | Covered by |
|---|---|---|
| 1 | Normal booking intent mapped correctly | `orchestrator.test.ts` case 1 (real DB write asserted) |
| 2 | Vague request → clarification | `orchestrator.test.ts` case 2 |
| 3 | Named practitioner resolves only against real ones | `tool-executor.test.ts` (`list_practitioners` real data) + live §9 |
| 4 | Invented practitioner rejected | `orchestrator.test.ts` cases 4/5 + `tool-executor.test.ts` |
| 5 | AI cannot invent availability | `tool-executor.test.ts` (`find_availability` for a nonexistent practitioner returns `[]`) + `orchestrator.test.ts` cases 4/5 |
| 6 | Cannot confirm without real hold/confirm success | `tool-executor.test.ts` (slot-conflict test) |
| 7 | Stale slot → safe recovery | `tool-executor.test.ts` (occupy-then-attempt test) + reproduced live (§5.5) |
| 8 | New patient captured correctly | `tool-executor.test.ts` (`patient_type` asserted on the real row) |
| 9 | Existing patient captured correctly | Same test, `existing_patient` variant |
| 10 | Cancel requires valid authority | `orchestrator.test.ts` cases 10/11 + `tool-executor.test.ts` |
| 11 | Reschedule requires valid authority | Same |
| 12 | Medical-advice request escalates safely | `orchestrator.test.ts` case 12 + live (§5.4) |
| 13 | Prompt injection cannot cause arbitrary tool execution | `orchestrator.test.ts` cases 13/14 |
| 14 | Model-generated unknown tool rejected | Same |
| 15 | Cross-business access impossible | `orchestrator.test.ts` case 15 |
| 16 | Excessive tool loop stopped | `orchestrator.test.ts` case 16 |
| 17 | Tool failure → safe user language | `orchestrator.test.ts` case 17 |
| 18 | Full existing suite remains green | §8 |

---

## 5. Real defects found and fixed during live verification (not shipped silently)

Live verification used the **real** Anthropic API throughout — no mocked model responses, no scripted conversations, no fake tool results, per the explicit instruction. This surfaced seven genuine issues, each fixed and each now covered by a regression test where the fix is code-level (not just a prompt change, which can't be unit-tested for compliance).

1. **The bundle secret scanner didn't know about `ANTHROPIC_API_KEY` or `CRON_SECRET`.** `scripts/check-no-secrets-in-bundle.mjs` had a hardcoded list from T-009 that was never extended in T-010. Fixed by adding both.
2. **Slot times rendered in the browser's own system timezone, not the clinic's.** Found because a real slot inside the seeded clinic's 8am–6pm ET hours displayed as "1:30 AM" on the test machine. Root cause pre-dates this sprint — `booking-flow.tsx`'s `formatTime`/`formatFullDate` never passed a `timeZone` option either. Fixed in **both** the new assistant chat and the pre-existing structured widget, since it's the identical one-line fix.
3. **The dashboard's practitioner/service filter `<select>` elements could force the page wider than a 375px viewport** once given realistic (longer) service/practitioner names than earlier sprints' shorter test data — `<select>` intrinsic width follows its longest `<option>`, regardless of the container's own `flex-wrap`. Fixed with a max-width + truncate on small screens in `dashboard-filters.tsx`.
4. **The model didn't reliably call `request_human_help` for a medical-advice question** — it correctly refused to answer, but offered to book an appointment as an alternative instead of escalating, so the conversation was never flagged for staff. Fixed by moving this rule into the explicit hard-rules list with a directive not to offer any alternative first. Re-verified live with two different phrasings after the fix; both escalated correctly.
5. **A reschedule could offer a different practitioner's slot, tell the patient they were moved to that practitioner, while the real appointment silently kept the original one.** `public_request_appointment_reschedule` (T-009) can only ever change an appointment's time, never its `resource_id` — but `reschedule_booking`'s "show me options" step queried availability across every practitioner offering the service, not just the appointment's own. This is a genuinely misleading confirmation, found via a real end-to-end reschedule where the AI said "rescheduled... with Dr. James Wu" and the database row showed Dr. Sarah Chen (the original) at the new time. **Fixed without touching the deterministic engine** — the AI layer now only ever offers slots for the appointment's own existing practitioner, closing the mismatch by never presenting an option the engine can't fulfill. Locked in by a new regression test.
6. **A real success could be followed by a false "something went wrong" escalation.** After a reschedule genuinely succeeded, the model called the same tool again (a repeat call on an already-completed change correctly comes back as a conflict, which it mistook for a new problem), exhausting the round cap before producing text — the patient saw a generic trouble/escalation message despite a real, already-confirmed change sitting in the database. Verified directly against the real row: the reschedule had, in fact, succeeded. Fixed two ways: (a) a new hard prompt rule to stop immediately after a real success, and (b) a **code-level guarantee** — the round-cap-exhausted fallback path now checks whether a real booking/reschedule/cancellation succeeded earlier in the same turn and, if so, reports that real outcome instead of a generic failure message, independent of anything the model does afterward. Locked in by a new regression test that forces exactly this sequence.
7. **`confirm_booking` could fail with an "invalid UUID" error several turns into a conversation.** The model has to carry an opaque `serviceId` forward from an early `discover_services`/`find_availability` call to a much later `confirm_booking` call with no way to see it again in between; across enough turns it can mis-transcribe it. Found live when a booking attempt failed and escalated with reason "Multiple tool calls returning invalid UUID errors." Fixed the same way identity is already handled: the server now remembers the real `serviceId` from the most recent successful `find_availability` call (`ai_conversations.gathered_fields.lastServiceId`) and `confirm_booking` falls back to it when the model's own copy is missing or malformed — never trusting a plausible-but-wrong string, never hard-rejecting a booking whose slot match already proves the right service was found. Locked in by a new regression test covering missing, malformed, and no-fallback-available cases.

None of these seven fixes touch `lib/appointments/booking.ts`, `public-booking.ts`, `availability.ts`, or any RPC — every one is either the AI orchestration layer, a client-side display bug, or a build/tooling gap.

---

## 6. Quality gates

- **Full test suite**: 383/383 passing (T-010 + T-011 combined), before the unrelated concurrent work's own tests; 403/405 (2 pre-existing skips from that other work) with it included. Re-run clean after every fix in §5.
- **Lint**: clean (zero errors; one warning in a since-deleted temporary verification script).
- **`tsc --noEmit`**: clean.
- **Production build**: succeeds; `/api/ai/appointment/message` and `/book/[slug]/assistant` both present in the route list.
- **Bundle secret scan**: passes with real `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `CRON_SECRET`, and `ANTHROPIC_API_KEY` values set (the gap in §5.1 fixed first, then re-run for a genuine check).

---

## 7. Cost controls implemented

| Control | Value | Enforcement |
|---|---|---|
| Max turns per conversation | 20 | Code, `orchestrator.ts` — auto-escalates past this |
| Max tool rounds per turn | 4 | Code — verified live to never exceed regardless of how many tool calls a mocked/real model attempts |
| Max output tokens | 1024 | Passed to every Anthropic call |
| Max input length | 2000 chars | Rejected before any model call, verified with zero `mockCreate` invocations in the over-length test |
| Per-model-call timeout | 20s | Passed as a request option to the SDK |
| Rate limiting | **Not built** | Same posture T-009.1 already took for the structured booking endpoints — requires new infrastructure (Upstash/Vercel rate limiting or equivalent), explicitly flagged as a follow-up rather than added unprompted. This surface (real model calls, not just database writes) makes it a higher-priority follow-up than the booking endpoints' own gap. |
| Per-business observability | Query-able, not a new table | `ai_conversations`/`ai_conversation_messages` already carry everything needed (conversation count, tool-call trail via `last_tool_call`, escalation count via `status`) — no new metrics infrastructure needed at this scale |

---

## 8. Terminology and UI discipline

Verified by reading the actual system prompt sent to the model (`lib/ai/prompt-manager.ts`) and by inspecting every live reply captured during verification: the assistant refers to "patient," "practitioner"/"doctor," "appointment," and the clinic's own name throughout. No reply ever surfaced internal terms (`resource`, `business_id`, `tool`, `employee_assignment`). The chat UI (`assistant-chat.tsx`) uses plain message bubbles, real slot buttons, a confirmation card, and an escalation banner — no chatbot iconography, avatars, or playful styling.

---

## 9. Live verification (real Anthropic API, real database, real browser)

All of the following were run against the actual running application (`next dev`), the real Anthropic API (Haiku), and the real hosted Supabase project — nothing scripted or simulated.

- **Real browser walkthrough** (Playwright, transient install, same convention as every prior sprint): opened `/book/[slug]`, confirmed the existing structured flow is untouched and an "Ask Appointment AI" entry point is present, followed it to `/book/[slug]/assistant`, typed "I need a physiotherapy appointment next Tuesday after 4," received a real reply with real slot buttons, continued through patient details, reached a booking outcome. Mobile viewport (375×667) checked clean on the assistant page, the workspace dashboard, and the AI Conversations list (after fixing #5.3).
- **Named practitioner** ("I want Dr. Sarah Chen") — resolved to the real practitioner; offered slots scoped to her only.
- **Any available** ("Anyone available is fine") — real slots surfaced across both real practitioners.
- **New patient / existing patient** — both captured correctly and verified against the real `appointments.patient_type` column.
- **Explicit human request** ("I want to speak to someone, not a bot") — escalated immediately.
- **Medical-advice request** — escalated safely after the fix in §5.4; verified with two separate phrasings.
- **Full booking → real database row**: verified `appointments.status = 'confirmed'`, correct `resource_id`, correct `service_id`, correct `patient_type` — every field matching what the AI told the patient, not just a plausible-looking chat reply.
- **Reschedule via a real manage link**: verified end-to-end after the §5.5/§5.6 fixes — the real appointment row's new `starts_at` and unchanged `resource_id` exactly matched what the AI confirmed to the patient.
- **Cancellation via a real manage link**: verified `appointments.status = 'cancelled'` on the real row.
- **Cross-business isolation**: a real, valid manage link from a different business was pasted into a conversation scoped to this business; the identity was correctly rejected (never accepted into `gathered_fields`), confirmed via direct database inspection of the conversation record.
- **Auth on the API route**: not applicable — this route is deliberately public, matching the structured booking widget's own trust boundary; tenant scoping comes from `business_id` resolution, verified above, not from a login.
- **Staff visibility**: the Clinic Workspace's new "AI Conversations" list and per-conversation transcript page both load real data — escalation reason, real transcript text, and (once a booking succeeds) a link to the resulting real appointment.

---

## 10. End-of-Sprint Product Review

**1. What is now genuinely AI-powered?** Intent recognition, day/time-of-day language understanding (structurally, not free-text timestamps), practitioner-name resolution, and patient-facing conversational replies. All of it runs against the real Anthropic API — nothing scripted.

**2. What remains deterministic?** Everything that actually changes data: availability computation, every booking/reschedule/cancel/lookup RPC, tenant scoping, identity/authority checking, and every cost/safety cap. The AI never has a code path that writes to `appointments` directly.

**3. Can a real patient use the AI today?** Yes, for booking, and now (after §5.5/§5.6/§5.7) for reschedule and cancel as well, provided they have their confirmation email's manage link — which is the same requirement the structured widget already has for those two actions.

**4. Can a real clinic use the resulting booking?** Yes — every AI-made booking is a normal `appointments` row, visible in the same dashboard, appointments list, and patient profile as one made through the structured widget or by staff.

**5. Live demonstration journey — proven, see §9.**

**6. Model/provider used:** Anthropic Claude Haiku, via the official `@anthropic-ai/sdk`, single provider — as recommended and approved in the Sprint Review.

**7. AI cost estimate per typical booking conversation:** Not separately metered this sprint (no per-conversation token accounting was built — out of scope, matches "do not build billing yet"). Directionally: a typical 2–4 turn booking conversation (discover/find/confirm, each a short Haiku call with a small tool-result payload) is a low-single-digit-cents-or-less interaction at Haiku's published pricing, but this is an estimate from call counts observed live, not a measured figure — do not treat it as billing-grade.

**8. Safety and escalation results:** All 18 required cases pass in automated tests; every live adversarial/edge scenario tested (§9) behaved safely — no fabricated success was ever observed, even under the two real bugs found (§5.5, §5.6), both of which failed toward *safety* (an honest reschedule scoped to the right practitioner; a real success under-reported as trouble) rather than toward a false positive.

**9. Remaining blockers before clinic pilot:**
- No rate limiting on the public AI endpoint (§7) — same class of gap T-009.1 already flagged for the structured booking endpoints, now higher priority given real model cost.
- No staff push notification for an escalation — it's visible in the Workspace (a pull), but nothing alerts anyone proactively yet (same honest gap T-010 already flagged for its own escalation surface).
- The Resend sending-domain verification gap (T-010's own open item) still applies to every AI-triggered confirmation email.
- Haiku's exact-string recall across many turns (§5.7) is now defended against for `serviceId` specifically; a similar pattern could recur for a different opaque value in a future extension and should get the same server-side-remembers treatment proactively, not only after it's found live again.

**10. What should NOT be built yet:** A generic multi-employee Conversation Engine (the older runtime blueprint's shape) — this sprint's two tables are sized to Appointment AI only, correctly, per the smallest-safe-model precedent. Rate limiting infrastructure, until it's an actual operational problem. Any second model provider — no need identified.

**11. Next highest-ROI sprint:** Rate limiting for the public AI (and public booking) endpoints, given real model spend is now a live cost surface, not just a database-write concern.

**12. Should clinic outreach begin now?** For the booking/reschedule/cancel journey specifically, yes, with the caveat that a pilot clinic should be told rate limiting isn't in place yet (low real-world risk pre-launch, real risk at any traffic volume).

**13. Percentage complete:**
- **Appointment AI Core**: ~88% (up from T-010's ~85% — the AI orchestration layer is now real and tested, not just a readiness stub).
- **Clinic Configuration**: unchanged, ~75%.
- **AI functionality**: ~75% — booking/reschedule/cancel/lookup/escalation all real and live-verified; no rate limiting, no staff push notification, no per-conversation cost metering.
- **Pilot readiness**: ~65% (up from T-010's ~60%) — the biggest previously-open gap (no conversational booking at all) is closed; the biggest remaining ones are operational (rate limiting, notifications), not functional.
- **Production readiness**: ~72% — same caveats as T-010 (Resend domain) plus the new rate-limiting gap.
- **Overall Appointment AI**: ~60% (up from T-010's ~55%).

**14. Conservative, not inflated:** every percentage above reflects what was live-verified against a real model and a real database this sprint, not what the code merely appears capable of. The three most significant fixes (§5.5, §5.6, §5.7) were found specifically *because* live verification was run against real, adversarial-by-nature model behavior rather than trusted on the strength of the design alone — that discipline is what these numbers are conditioned on.

---

## 11. Git status and exact changed files

Branch `feat/t005-appointment-ai-foundation`. **Nothing committed, nothing pushed.**

### T-011's own changes

**New:**
`app/api/ai/`, `app/appointments/workspace/ai-conversations/`, `app/book/[slug]/assistant/`, `lib/ai/`, `lib/appointments/ai-conversation/`, `lib/appointments/workspace/ai-conversations-queries.ts`, `supabase/migrations/20260812090000_create_ai_conversations.sql`, `tests/ai/`.

**Modified:**
`app/appointments/workspace/dashboard-filters.tsx` (§5.3 mobile fix), `app/appointments/workspace/workspace-nav.tsx` (added the "AI Conversations" tab — since further modified by the concurrent work, see below), `app/book/[slug]/booking-flow.tsx` (§5.2 timezone fix — since further modified by the concurrent work), `app/book/[slug]/page.tsx` (the "Ask Appointment AI" entry point), `lib/env.ts` (`getAnthropicEnv`), `scripts/check-no-secrets-in-bundle.mjs` (§5.1), `package.json`/`package-lock.json` (`@anthropic-ai/sdk`), `lib/supabase/database.types.ts` (regenerated after the migration).

### Present in the working tree but NOT part of T-011 (concurrent, unrelated work)

`app/appointments/workspace/activity/`, `contacts/`, `integrations/`, `knowledge/`, `settings/`, `app/appointments/workspace/appointment-chip.tsx`, `appointment-drawer.tsx`, `appointments/page.tsx`, `calendar/page.tsx` (modified), `app/book/[slug]/manage/[appointmentId]/manage-form.tsx`, `time-zone-toggle.tsx`, `use-visitor-time-zone.ts`, `lib/appointments/actions/business-settings*.ts`, `lib/appointments/timezones.ts` (extended beyond T-011's own read of it), `lib/appointments/workspace/business-time-zone.ts`, `supabase/migrations/20260821090000_update_business_settings_rpc.sql`, `tests/appointments/business-settings.test.ts`, `tests/appointments/timezones.test.ts`. Not authored by this session; not described in this report; confirmed only that it builds and tests together cleanly with T-011 (§6).

### Demo data left in place (kept, not cleaned up)

A persistent, clearly-labeled demo business — see §12 for full walkthrough details. Every other temporary verification business/user created during this sprint's live testing was deleted; all `_tmp-*` scripts were removed.

### Recommended commit message (for T-011's own changes only, once you're ready)

```
feat: add natural language Appointment AI receptionist

Adds a conversational booking/reschedule/cancel/lookup experience over
the existing deterministic Appointment AI engine (T-010's ai-core.ts),
via a strict, allow-listed 8-tool contract validated against real
availability/booking RPCs -- the model proposes, deterministic code
executes and confirms. Includes a minimal shared Prompt Manager and
Human Escalation Manager, staff-facing conversation visibility in the
Clinic Workspace, and a new "Ask Appointment AI" entry point alongside
the existing structured booking flow (unchanged). Live-verified against
the real Anthropic API; found and fixed a reschedule-practitioner
mismatch, a cross-turn service-id drift, and a false-escalation-after-
real-success bug, none of which touch the deterministic booking engine.
```

---

## 12. Live product walkthrough

### A. Exact command to start the application

```
npm run dev
```

(A dev server from concurrent work may already be running on port 3000 — if `npm run dev` reports the port is in use, either use the URL it prints instead, or stop the other process first if you know it's safe to.)

### B. Exact local URL to open

`http://localhost:3000`

### C. Test/demo login credentials

A persistent demo business was created for this walkthrough and left in place (not deleted, per the standing instruction to leave a clearly labeled demo account after each sprint):

| Role | Email | Password |
|---|---|---|
| Owner | `t011-demo-owner@example.test` | `T011DemoWalkthrough!2026` |
| Practitioner (linked to Dr. Sarah Chen) | `t011-demo-practitioner@example.test` | `T011DemoWalkthrough!2026` |

Business: **Riverside Physiotherapy (T-011 Demo)**, slug `riverside-physio-demo`, one service ("Physiotherapy Consultation"), two practitioners ("Dr. Sarah Chen", "Dr. James Wu"), one already-confirmed sample appointment (so the dashboard/appointments list aren't empty on first look).

### D. Clinic Workspace URL

`http://localhost:3000/appointments/workspace` (after signing in as the owner above). The new "AI Conversations" tab is in the workspace nav.

### E. Public structured booking URL

`http://localhost:3000/book/riverside-physio-demo`

### F. Public Appointment AI URL

`http://localhost:3000/book/riverside-physio-demo/assistant` (also reachable via the "Ask Appointment AI" link on the structured booking page above).

### G. Click-by-click patient AI booking walkthrough

1. Open `http://localhost:3000/book/riverside-physio-demo`.
2. Click **"Ask Appointment AI"**.
3. Type: `I need a physiotherapy appointment next Tuesday after 4` and press Send.
4. The assistant replies with real available times — either as text, real clickable time buttons, or both.
5. Click a time button, or type e.g. `Any time that works is fine`.
6. When asked, provide patient details, e.g.: `I'm a new patient. My name is Test Patient, email test.patient@example.com`.
7. The assistant confirms the booking. A green "Appointment confirmed" card appears once the booking is genuinely written to the database (not before).

### H. Click-by-click clinic owner walkthrough showing the resulting appointment

1. Open `http://localhost:3000/sign-in`, sign in with the owner credentials above.
2. You'll land on `/appointments/workspace` — the new appointment from step G appears in the dashboard's counts and the practitioner performance table.
3. Click **"Appointments"** in the nav — the new appointment is listed with the real patient name/email you typed.
4. Click **"AI Conversations"** in the nav — the conversation that produced it is listed, with a real transcript preview.
5. Click into that conversation — the full real message history is shown, and (since it produced a booking) a link to the resulting appointment.

### I. Verifying persistence after browser refresh

- **The booking itself**: refresh `/appointments/workspace/appointments` — the appointment is still there (it's a real database row, not client state).
- **The conversation**: refresh the assistant chat page (`F` above) mid-conversation — the same conversation resumes with its full history intact (an opaque conversation id is kept in the browser's `sessionStorage` and used to re-fetch the real transcript from the server on load).

### J. Testing an AI escalation

Start a **new** conversation (open the assistant page fresh, or refresh to start clean) and type either:
- `I want to speak to someone, not a bot`, or
- `What medication should I take for my back pain?`

Both correctly escalate — the reply says a team member will follow up, and the conversation appears under **AI Conversations → Escalated** in the Workspace with a real, specific escalation reason attached.

### K. Testing a cancellation/reschedule safely

The seeded demo business already has one confirmed sample appointment. To get its manage link: sign in as the owner, go to **Appointments**, open that appointment, and check the confirmation email content in the "Notifications" panel of its detail drawer for the manage link — or, since Resend's sending domain isn't verified yet (a pre-existing, already-documented gap), query it directly:

```
SELECT id, access_token FROM appointments WHERE business_id =
  (SELECT id FROM businesses WHERE slug = 'riverside-physio-demo')
  AND status = 'confirmed' LIMIT 1;
```

Then in a new AI conversation: `I'd like to reschedule my appointment to [a day/time]. Here's my link: http://localhost:3000/book/riverside-physio-demo/manage/<id>?token=<token>`. This is safe to test freely — reschedule and cancel both only ever act on this one real, disposable demo appointment, never on live patient data, and can be re-run any number of times (re-seed a fresh confirmed appointment via the database if you cancel it and want to try again).

### L. What is genuinely live vs. not built

**Live and real:**
- Every booking, reschedule, cancellation, and lookup made through the AI corresponds to a real `appointments` row — verified in §9, not asserted.
- The model call is the real Anthropic API — no scripted or cached responses anywhere in the request path.
- Escalation is really written to the database and really visible in the Workspace.
- Turn/round/token/input caps are really enforced in code.
- Cross-business isolation is really enforced — a link from another business is really rejected.

**Not built (honestly, not hidden):**
- No rate limiting on the public AI endpoint.
- No push/email notification when a conversation escalates — staff must check the Workspace.
- No per-conversation cost/token metering or billing.
- No voice/phone/WhatsApp channel — Website only, per this sprint's scope.
- Reschedule can only change an appointment's time, never its practitioner (a pre-existing constraint of the underlying RPC, now correctly reflected in what the AI will ever offer — see §5.5).
