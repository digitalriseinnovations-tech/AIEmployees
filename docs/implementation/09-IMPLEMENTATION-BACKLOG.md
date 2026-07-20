# Implementation Backlog

> **Purpose:** Break the first production slice into small, sequential, independently completable tasks.
> **Scope:** All 36 tasks needed to reach [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md)'s acceptance definition. Sprint grouping matches [10-MVP-SPRINT-PLAN.md](10-MVP-SPRINT-PLAN.md).
> **Status:** Planning only — no code written. Task IDs are stable references for future commits/PRs to link back to.

Tasks are strictly sequential within a sprint unless a dependency explicitly allows parallel work. **Task T-001 is the mandatory starting point** — nothing else may begin first, per this task's own instruction to establish/verify authentication, business membership, and tenant isolation before anything else.

## Sprint 1 — Authentication, tenancy, audit foundation

### T-001 — Provision database and auth provider; establish identity schema
- **Objective:** Stand up Supabase (or ratified alternative), create `users`, `businesses`, `business_memberships` tables with migrations.
- **Files likely affected:** New `lib/db/` (client + schema), new `prisma/schema.prisma` (or equivalent), `.env.local` (not committed).
- **Database impact:** Creates the first three tables in the repository.
- **Dependency:** None — this is the starting task.
- **Acceptance criteria:** Migration runs cleanly against a fresh database; tables match [04-DATABASE-IMPLEMENTATION-PLAN.md](04-DATABASE-IMPLEMENTATION-PLAN.md).
- **Automated tests:** Migration up/down test.
- **Manual tests:** Inspect tables in Supabase console.
- **Rollback concern:** None — no prior schema exists to conflict with.
- **Estimated complexity:** Medium.

### T-002 — Tenant-scoped data-access helper and RLS policies
- **Objective:** Build the single server-side helper every future query goes through, enforcing `business_id` scoping; enable RLS on all tenant tables as they're created.
- **Files likely affected:** `lib/db/tenant-context.ts` (new), RLS policy migrations.
- **Database impact:** RLS policies on `businesses`, `business_memberships`.
- **Dependency:** T-001.
- **Acceptance criteria:** A query made without a resolved `business_id` throws rather than returning unscoped data.
- **Automated tests:** Unit test that an unscoped query is rejected.
- **Manual tests:** None beyond automated coverage.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

### T-003 — Audit logging foundation
- **Objective:** Create `audit_logs` table and a single logging helper.
- **Files likely affected:** `lib/audit/log.ts` (new), migration for `audit_logs`.
- **Database impact:** Creates `audit_logs`.
- **Dependency:** T-001, T-002.
- **Acceptance criteria:** Calling the helper from a test route produces a correctly shaped row.
- **Automated tests:** Unit test on the helper.
- **Manual tests:** None.
- **Rollback concern:** None.
- **Estimated complexity:** Small.

### T-004 — Sign-up / sign-in flow
- **Objective:** Working authentication UI and server-side session handling.
- **Files likely affected:** `app/(auth)/sign-up`, `app/(auth)/sign-in`, `middleware.ts` (new).
- **Database impact:** Writes to `users` (via auth provider sync).
- **Dependency:** T-001.
- **Acceptance criteria:** A new user can sign up, sign in, sign out; an unauthenticated request to a protected route is rejected.
- **Automated tests:** E2E sign-up/sign-in/sign-out flow.
- **Manual tests:** Manual click-through in a browser.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

### T-005 — Business creation and team invite flow
- **Objective:** A signed-in user can create a business (becoming `owner`) and invite teammates (`business_memberships`).
- **Files likely affected:** `app/(dashboard)/onboarding`, `app/(dashboard)/settings/team`, Server Actions for both.
- **Database impact:** Writes to `businesses`, `business_memberships`.
- **Dependency:** T-002, T-003, T-004.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Steps 1–2 pass manually.
- **Automated tests:** Integration test covering create-business → invite → accept.
- **Manual tests:** Full click-through, including the invite email link.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

### T-006 — Mandatory tenant-isolation test
- **Objective:** Prove Business A cannot read/write Business B's data through the API, per [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md).
- **Files likely affected:** New test suite, e.g., `tests/tenancy/isolation.test.ts`.
- **Database impact:** None (test-only, uses seed data).
- **Dependency:** T-001–T-005.
- **Acceptance criteria:** Test suite fails if any tenant table is queryable cross-business; passes today against `businesses`/`business_memberships`, and must be re-run against every table added in later sprints.
- **Automated tests:** This task *is* the automated test.
- **Manual tests:** None.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.
- **Note:** Sprint 1 is not considered done until T-006 passes. This satisfies the instruction that "the first task must establish or verify authentication, business membership, and tenant isolation."

## Sprint 2 — Knowledge foundation

### T-007 — Knowledge schema and pgvector setup
- **Objective:** Create `knowledge_sources`, `knowledge_entries` with a vector column; enable the `pgvector` extension.
- **Files likely affected:** Migration files.
- **Database impact:** New tables, new Postgres extension.
- **Dependency:** T-002.
- **Acceptance criteria:** Tables exist with RLS enabled.
- **Automated tests:** Migration test; RLS test (extend T-006's suite).
- **Manual tests:** None.
- **Rollback concern:** Enabling an extension is low-risk but should be confirmed supported by the hosting provider before relying on it.
- **Estimated complexity:** Small.

### T-008 — Knowledge entry CRUD and approval UI
- **Objective:** Business user can add, edit, and approve knowledge entries.
- **Files likely affected:** `app/(dashboard)/knowledge`, Server Actions.
- **Database impact:** Writes to `knowledge_sources`, `knowledge_entries`.
- **Dependency:** T-007.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Step 4 passes manually; draft entries are visibly distinct from approved ones.
- **Automated tests:** Integration test for create/approve.
- **Manual tests:** Click-through.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

### T-009 — Knowledge Engine retrieval and embedding pipeline
- **Objective:** Implement `retrieveKnowledge`/`reportMissingKnowledge` per [05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md), including embedding generation on entry approval.
- **Files likely affected:** `lib/engines/knowledge.ts` (new).
- **Database impact:** Writes `embedding` column on approve.
- **Dependency:** T-007, T-008.
- **Acceptance criteria:** A seeded approved entry is retrievable by a semantically similar query; a draft entry is never retrievable.
- **Automated tests:** Unit test on retrieval scoping and confidence threshold behavior.
- **Manual tests:** None.
- **Rollback concern:** Embedding provider outage — verify the failure mode is a retryable error, not a crash.
- **Estimated complexity:** Medium.

### T-010 — Knowledge retrieval test harness
- **Objective:** Repeatable test fixture (seeded FAQs) used by every later employee test.
- **Files likely affected:** `tests/fixtures/knowledge.ts`.
- **Database impact:** None (test seed data only).
- **Dependency:** T-009.
- **Acceptance criteria:** Fixture produces consistent, known-good retrieval results.
- **Automated tests:** This task is test infrastructure.
- **Manual tests:** None.
- **Rollback concern:** None.
- **Estimated complexity:** Small.

## Sprint 3 — Conversation model, message model, website widget

### T-011 — Conversation and message schema plus Conversation Engine core
- **Objective:** Create `conversations`/`messages`; implement `createConversation`, `appendMessage`, `attachContact`, `getConversationContext`, `requestEscalation` per [05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md).
- **Files likely affected:** Migrations, `lib/engines/conversation.ts` (new).
- **Database impact:** New tables.
- **Dependency:** T-002.
- **Acceptance criteria:** Functions pass unit tests independent of any channel or employee.
- **Automated tests:** Unit tests per function.
- **Manual tests:** None.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

### T-012 — Employee catalogue schema and seed
- **Objective:** Create `employee_definitions`, `employee_assignments`; seed Lead Generation AI and Appointment AI (plus the five deferred employees marked unavailable).
- **Files likely affected:** Migrations, `prisma/seed.ts` (or equivalent).
- **Database impact:** New tables, seed data.
- **Dependency:** T-002.
- **Acceptance criteria:** Catalogue is queryable; a business can create an `employee_assignments` row referencing Lead Generation AI.
- **Automated tests:** Integration test for activation.
- **Manual tests:** None.
- **Rollback concern:** None.
- **Estimated complexity:** Small.

### T-013 — Channel connections schema and website configuration UI
- **Objective:** Create `channel_connections`; UI for activating Website on an employee assignment (Step 5 of the first slice).
- **Files likely affected:** Migration, `app/(dashboard)/channels`.
- **Database impact:** New table.
- **Dependency:** T-011, T-012.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Step 5 passes manually; activation is blocked without at least one approved knowledge entry.
- **Automated tests:** Integration test for the activation guard.
- **Manual tests:** Click-through.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

### T-014 — Website widget script and public message endpoint
- **Objective:** Embeddable widget + public, rate-limited, domain-restricted message endpoint per [07-MVP-CHANNEL-CONTRACTS.md](07-MVP-CHANNEL-CONTRACTS.md).
- **Files likely affected:** `public/widget.js` (new), `app/api/widget/messages/route.ts` (new).
- **Database impact:** Writes `conversations`/`messages` via the Conversation Engine.
- **Dependency:** T-011, T-013.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Step 6 passes manually from an actual embedded widget on a test page; requests from a non-allow-listed domain are rejected before any write.
- **Automated tests:** Integration test for domain restriction and rate limiting.
- **Manual tests:** Embed on a real test page, send a message.
- **Rollback concern:** This is the first fully public, unauthenticated endpoint — review rate limits before any real traffic.
- **Estimated complexity:** Large.

## Sprint 4 — Lead Generation AI runtime

### T-015 — Workflow Engine core
- **Objective:** Implement `decideNextStep`, `evaluateCondition`, `waitForEvent`, `requiresApproval`, `recordTransition` per [05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md); wire Inngest (proposed).
- **Files likely affected:** `lib/engines/workflow.ts` (new), Inngest function definitions.
- **Database impact:** New `workflow_events` table.
- **Dependency:** T-011.
- **Acceptance criteria:** A test decision flow (answer/escalate branch) executes and logs correctly.
- **Automated tests:** Unit tests per function; one durable-wait integration test.
- **Manual tests:** None.
- **Rollback concern:** Introducing a new job-runner dependency — confirm local dev experience before the team relies on it daily.
- **Estimated complexity:** Large.

### T-016 — Contacts and leads schema
- **Objective:** Create `contacts`, `leads`.
- **Files likely affected:** Migrations.
- **Database impact:** New tables.
- **Dependency:** T-002.
- **Acceptance criteria:** Tables match [04-DATABASE-IMPLEMENTATION-PLAN.md](04-DATABASE-IMPLEMENTATION-PLAN.md), including contact-matching index.
- **Automated tests:** Migration test.
- **Manual tests:** None.
- **Rollback concern:** None.
- **Estimated complexity:** Small.

### T-017 — Lead Generation AI answer flow
- **Objective:** Wire Knowledge Engine + Workflow Engine + Conversation Engine into a working "answer or escalate" runtime.
- **Files likely affected:** `lib/employees/lead-generation-ai.ts` (new).
- **Database impact:** None new (uses existing tables).
- **Dependency:** T-009, T-014, T-015.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Step 7 passes against the T-010 fixture.
- **Automated tests:** Integration test: seeded FAQ → correct answer; unanswerable question → escalation, not a fabricated answer.
- **Manual tests:** Live conversation via the widget from T-014.
- **Rollback concern:** First real AI model call in production — confirm cost/latency are acceptable before wide rollout.
- **Estimated complexity:** Large.

### T-018 — Contact capture and consent flow
- **Objective:** Lead Generation AI requests and validates contact info, records consent.
- **Files likely affected:** `lib/employees/lead-generation-ai.ts` (extend).
- **Database impact:** Writes `contacts`.
- **Dependency:** T-016, T-017.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Step 8 passes; invalid email is rejected and re-asked, not saved.
- **Automated tests:** Unit test on validation; integration test on contact matching by email.
- **Manual tests:** Live conversation.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

### T-019 — Lead creation and qualification
- **Objective:** Implement `createLead` (Automation Engine) and qualification logic.
- **Files likely affected:** `lib/engines/automation.ts` (new, first functions), `lib/employees/lead-generation-ai.ts` (extend).
- **Database impact:** Writes `leads`, `automation_runs`.
- **Dependency:** T-018.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Steps 9–10 pass; duplicate leads within the dedup window are merged, not duplicated.
- **Automated tests:** Integration test including the dedup case.
- **Manual tests:** Live conversation, verify Leads module shows the result.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

### T-020 — Escalation flow
- **Objective:** Wire `requestEscalation` to an actual business notification.
- **Files likely affected:** `lib/employees/lead-generation-ai.ts` (extend), minimal `notifications` write.
- **Database impact:** Writes `escalations`-equivalent state on `conversations`, `notifications`.
- **Dependency:** T-017.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Step 17 passes for the "no human configured" error state as well as the happy path.
- **Automated tests:** Integration test for both states.
- **Manual tests:** Trigger a real escalation via the widget.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

## Sprint 5 — Availability model, Appointment AI, booking, confirmation

### T-021 — Availability schema and configuration UI
- **Objective:** Create `availability_rules`; business user sets working hours.
- **Files likely affected:** Migration, `app/(dashboard)/settings/availability`.
- **Database impact:** New table.
- **Dependency:** T-002.
- **Acceptance criteria:** Business can save working hours; validation prevents impossible ranges (e.g., end before start).
- **Automated tests:** Unit test on validation.
- **Manual tests:** Click-through.
- **Rollback concern:** None.
- **Estimated complexity:** Small.

### T-022 — Appointments schema
- **Objective:** Create `appointments`.
- **Files likely affected:** Migration.
- **Database impact:** New table.
- **Dependency:** T-016.
- **Acceptance criteria:** Matches [04-DATABASE-IMPLEMENTATION-PLAN.md](04-DATABASE-IMPLEMENTATION-PLAN.md).
- **Automated tests:** Migration test.
- **Manual tests:** None.
- **Rollback concern:** None.
- **Estimated complexity:** Small.

### T-023 — Race-safe availability lookup
- **Objective:** Compute open slots from `availability_rules` minus existing `appointments`, safe under concurrent booking attempts.
- **Files likely affected:** `lib/engines/automation.ts` (extend, availability read function).
- **Database impact:** Read-only; booking write uses a DB-level constraint or transaction to prevent double-booking.
- **Dependency:** T-021, T-022.
- **Acceptance criteria:** Two simultaneous booking attempts for the same slot: exactly one succeeds, the other gets `conflict: true`.
- **Automated tests:** Concurrency test (parallel booking attempts).
- **Manual tests:** None (concurrency is hard to demo manually).
- **Rollback concern:** Getting this wrong causes real double-bookings in production — do not ship without the concurrency test passing.
- **Estimated complexity:** Medium.

### T-024 — Appointment AI booking flow
- **Objective:** Offer slots, handle selection, create the appointment.
- **Files likely affected:** `lib/employees/appointment-ai.ts` (new).
- **Database impact:** Writes `appointments`, `automation_runs`.
- **Dependency:** T-023.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Steps 11–13 pass, including the re-offer-on-conflict path.
- **Automated tests:** Integration test for happy path and conflict path.
- **Manual tests:** Live conversation through to a real booking.
- **Rollback concern:** None beyond T-023's.
- **Estimated complexity:** Large.

### T-025 — Handoff between Lead Generation AI and Appointment AI
- **Objective:** Workflow Engine decision that transfers an in-progress conversation from one employee to the other.
- **Files likely affected:** `lib/engines/workflow.ts` (extend), both employee runtime files.
- **Database impact:** `workflow_events` entries for the handoff.
- **Dependency:** T-017, T-024.
- **Acceptance criteria:** A single conversation seamlessly moves from answering questions to booking, with correct attribution to each employee in the audit trail.
- **Automated tests:** End-to-end integration test covering Steps 6–13 in one flow.
- **Manual tests:** Full live walkthrough.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

## Sprint 6 — Email channel, notifications, retries, delivery tracking

### T-026 — Email channel configuration and domain verification
- **Objective:** Business connects/verifies a sending domain and inbound address.
- **Files likely affected:** `app/(dashboard)/channels/email`, `channel_connections` writes.
- **Database impact:** Writes `channel_connections`, `integration_credentials`.
- **Dependency:** T-013.
- **Acceptance criteria:** SPF/DKIM verification status is visibly correct before enabling production sends.
- **Automated tests:** Integration test on the verification-gate logic.
- **Manual tests:** Real domain verification with a test domain.
- **Rollback concern:** Misconfigured DNS is a real-world deliverability risk — test thoroughly before enabling for a real business.
- **Estimated complexity:** Medium.

### T-027 — Outbound email via Automation Engine
- **Objective:** Implement `sendEmail` per [05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md), integrated with Resend (proposed), with retry.
- **Files likely affected:** `lib/engines/automation.ts` (extend).
- **Database impact:** Writes `automation_runs`.
- **Dependency:** T-015 (retry via Workflow/Inngest), T-026.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Step 14 passes, including the retry-then-fail path.
- **Automated tests:** Integration test with a mocked provider failure.
- **Manual tests:** Real email received in an inbox.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

### T-028 — Inbound email webhook and threading
- **Objective:** Receive inbound email, match to a contact/conversation, feed into Lead Generation AI the same way a website message does.
- **Files likely affected:** `app/api/webhooks/email/route.ts` (new).
- **Database impact:** Writes `conversations`, `messages`, `contacts` via existing engine functions.
- **Dependency:** T-011, T-026.
- **Acceptance criteria:** An inbound email produces the same downstream behavior as a widget message (Steps 6–17 all work identically over Email).
- **Automated tests:** Integration test with a simulated webhook payload; idempotency test (duplicate webhook delivery doesn't duplicate the message).
- **Manual tests:** Send a real email to the test inbound address.
- **Rollback concern:** Webhook signature verification must be correct before going live — misconfiguration here is a spoofing risk.
- **Estimated complexity:** Large.

### T-029 — Notifications, delivery tracking, and confirmation wiring
- **Objective:** Create `notifications`; wire delivery webhook events; connect appointment booking to the confirmation-email trigger end to end.
- **Files likely affected:** Migration, `app/api/webhooks/email-delivery/route.ts` (new).
- **Database impact:** New `notifications` table.
- **Dependency:** T-024, T-027.
- **Acceptance criteria:** [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) Steps 14–15 pass end to end.
- **Automated tests:** Integration test covering delivered/bounced states.
- **Manual tests:** Full live booking-to-confirmation walkthrough.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

## Sprint 7 — Analytics, employee activity, operational dashboard, error monitoring

### T-030 — Usage event emission
- **Objective:** Create `usage_events`; wire `recordEvent` calls at every point listed in [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md)'s "Analytics event" column.
- **Files likely affected:** `lib/engines/analytics.ts` (new), touch every prior engine/employee file to add event calls.
- **Database impact:** New table.
- **Dependency:** All of Sprints 1–6.
- **Acceptance criteria:** A full 17-step journey produces the complete expected event list.
- **Automated tests:** Integration test asserting event count/names after a scripted journey.
- **Manual tests:** None.
- **Rollback concern:** None (additive, best-effort writes).
- **Estimated complexity:** Medium.

### T-031 — Analytics aggregation and dashboard
- **Objective:** Implement `getEmployeePerformance`/`getFunnelOutcomes`; build the Analytics module UI.
- **Files likely affected:** `lib/engines/analytics.ts` (extend), `app/(dashboard)/analytics`.
- **Database impact:** Read-only.
- **Dependency:** T-030.
- **Acceptance criteria:** Dashboard shows correct counts against seeded test data.
- **Automated tests:** Unit tests on aggregation queries.
- **Manual tests:** Visual check against known seed data.
- **Rollback concern:** None.
- **Estimated complexity:** Medium.

### T-032 — Error monitoring
- **Objective:** Wire Sentry (proposed) into every Route Handler/Server Action.
- **Files likely affected:** `sentry.client.config.ts`, `sentry.server.config.ts` (new), instrumentation across existing routes.
- **Database impact:** None.
- **Dependency:** None (can run in parallel with T-030–031, listed here to match sprint grouping).
- **Acceptance criteria:** A forced error in a staging deploy appears in the monitoring dashboard.
- **Automated tests:** None meaningful (monitoring wiring is verified manually).
- **Manual tests:** Force an error, confirm it's captured.
- **Rollback concern:** None.
- **Estimated complexity:** Small.

## Sprint 8 — Security review, E2E testing, seeded demo business, deployment readiness

### T-033 — Full end-to-end automated test
- **Objective:** Automate all 17 steps of [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md) as one test suite against a seeded demo business.
- **Files likely affected:** `tests/e2e/first-production-slice.test.ts` (new).
- **Database impact:** Test-only, seeded and torn down.
- **Dependency:** All prior sprints.
- **Acceptance criteria:** Suite passes reliably (not flaky) in CI.
- **Automated tests:** This task is the test suite.
- **Manual tests:** One final live click-through as a sanity check alongside the automated run.
- **Rollback concern:** None.
- **Estimated complexity:** Large.

### T-034 — Security review pass
- **Objective:** Walk every item in [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md) against the actual built system and fix gaps found.
- **Files likely affected:** Varies by finding.
- **Database impact:** Varies by finding.
- **Dependency:** T-033.
- **Acceptance criteria:** Every checklist item in doc 08 is either satisfied or explicitly logged as a deferred, tracked gap (not silently skipped).
- **Automated tests:** Re-run T-006's tenant-isolation suite against the full, final schema.
- **Manual tests:** Manual review of secret handling, error redaction.
- **Rollback concern:** May surface a real vulnerability requiring a hotfix before launch — budget time for this.
- **Estimated complexity:** Large.

### T-035 — Seeded demo business
- **Objective:** A reproducible script that creates a realistic demo business with knowledge, availability, and history, usable for sales demos and onboarding QA.
- **Files likely affected:** `scripts/seed-demo.ts` (new).
- **Database impact:** Inserts demo data (clearly marked, easy to purge).
- **Dependency:** T-033.
- **Acceptance criteria:** Running the script produces a business that can complete the full journey live in a demo.
- **Automated tests:** Script runs without error in CI as part of test setup.
- **Manual tests:** Live demo walkthrough.
- **Rollback concern:** Ensure demo data is clearly distinguishable from real tenant data and never counted in real usage/billing metrics.
- **Estimated complexity:** Small.

### T-036 — Deployment readiness
- **Objective:** Production environment variables set, [24-Release-Checklist.md](../24-Release-Checklist.md) passes, production email sending domain verified.
- **Files likely affected:** Vercel project configuration (not repo files).
- **Database impact:** None (production database provisioning, not schema change).
- **Dependency:** T-033, T-034.
- **Acceptance criteria:** `docs/24-Release-Checklist.md` fully passes.
- **Automated tests:** CI pipeline green on the release branch.
- **Manual tests:** Full production smoke test with a real (internal) business.
- **Rollback concern:** First real production deploy — confirm a rollback plan (previous Vercel deployment) is ready before cutting over.
- **Estimated complexity:** Medium.
