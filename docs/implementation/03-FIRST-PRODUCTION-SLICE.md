# First Production Slice

> **Purpose:** Define one complete, real, end-to-end customer journey in enough implementation detail that it can be broken into backlog tasks without further design decisions.
> **Scope:** The 17-step journey below, scoped to the first production release (Lead Generation AI + Appointment AI, Website + Email). WhatsApp/Phone equivalents of these steps are out of scope here — see [07-MVP-CHANNEL-CONTRACTS.md](07-MVP-CHANNEL-CONTRACTS.md).
> **Status:** Design-complete, not built. This is the acceptance definition for "the MVP works" — [09-IMPLEMENTATION-BACKLOG.md](09-IMPLEMENTATION-BACKLOG.md) and [10-MVP-SPRINT-PLAN.md](10-MVP-SPRINT-PLAN.md) exist to make every step below true.

Each step lists: user action, AI employee responsibility, engine used, channel used, database write, server action/API, background job, external integration, success state, error state, audit event, analytics event.

## Step 1 — A business is created

- **User action:** Founder/owner signs up and creates a business.
- **AI employee responsibility:** None.
- **Engine used:** None (foundation service: authentication).
- **Channel used:** Dashboard (not a Blueprint channel — internal product surface).
- **Database write:** `users` (if new), `businesses`.
- **Server action/API:** `POST /api/businesses` (Server Action).
- **Background job:** None.
- **External integration:** Supabase Auth (ratified).
- **Success state:** Business record exists; creator is owner-role member.
- **Error state:** Duplicate business name (if uniqueness enforced) → inline validation error; auth failure → sign-up error.
- **Audit event:** `business.created`.
- **Analytics event:** `business_created`.

## Step 2 — A business user is invited

- **User action:** Owner invites a teammate by email.
- **AI employee responsibility:** None.
- **Engine used:** None (foundation services: authorization, business memberships).
- **Channel used:** Dashboard; invite delivered via Email (Automation Engine).
- **Database write:** `business_memberships` (pending), invite token record.
- **Server action/API:** `POST /api/businesses/:id/invites`.
- **Background job:** Send invite email (Automation Engine action).
- **External integration:** Resend (ratified).
- **Success state:** Invite email delivered; invitee can accept and gets `member` role.
- **Error state:** Invalid email → validation error; send failure → retried by Automation Engine, surfaced to owner if exhausted.
- **Audit event:** `business_membership.invited`, `business_membership.accepted`.
- **Analytics event:** `team_member_invited`.

## Step 3 — The business adds website information

- **User action:** Owner fills in business profile (name, description, hours, contact info).
- **AI employee responsibility:** None directly — this becomes input to Knowledge Governance-adjacent content, but for MVP it's manually curated, not governed.
- **Engine used:** None.
- **Channel used:** Dashboard.
- **Database write:** `businesses` (profile fields).
- **Server action/API:** `PATCH /api/businesses/:id`.
- **Background job:** None.
- **External integration:** None.
- **Success state:** Profile saved and visible in Settings.
- **Error state:** Validation error on malformed fields (e.g., invalid URL).
- **Audit event:** `business.profile_updated`.
- **Analytics event:** None (not funnel-relevant).

## Step 4 — Approved business knowledge is configured

- **User action:** Owner adds FAQ/knowledge entries and marks them approved.
- **AI employee responsibility:** None (Knowledge Governance AI is deferred; approval is manual for MVP).
- **Engine used:** Knowledge Engine (write path: store + embed).
- **Channel used:** Dashboard (Knowledge module).
- **Database write:** `knowledge_sources`, `knowledge_entries` (with `approved_at` set).
- **Server action/API:** `POST /api/knowledge-entries`, `POST /api/knowledge-entries/:id/approve`.
- **Background job:** Generate embedding for the entry (pgvector).
- **External integration:** Embedding model (Anthropic/Vercel AI SDK, proposed).
- **Success state:** Entry stored, embedded, and retrievable.
- **Error state:** Embedding generation failure → entry saved as draft, retry queued, owner sees "not yet searchable" state.
- **Audit event:** `knowledge_entry.created`, `knowledge_entry.approved`.
- **Analytics event:** `knowledge_entry_approved`.

## Step 5 — Website chat is activated

- **User action:** Owner activates Lead Generation AI on the Website channel and copies the embed snippet.
- **AI employee responsibility:** None yet (this is instance configuration, not runtime).
- **Engine used:** None.
- **Channel used:** Website (setup, not yet live traffic).
- **Database write:** `employee_assignments` (Lead Generation AI instance, active=true), `channel_connections` (Website, linked to employee_assignment).
- **Server action/API:** `POST /api/employee-assignments`, `POST /api/channel-connections`.
- **Background job:** None.
- **External integration:** None.
- **Success state:** Widget snippet generated, channel shows "active."
- **Error state:** Activation blocked if no approved knowledge exists yet → inline guidance to complete Step 4 first.
- **Audit event:** `employee_assignment.activated`, `channel_connection.created`.
- **Analytics event:** `employee_activated`.

## Step 6 — A visitor asks a question

- **User action:** Anonymous website visitor opens the widget and types a question.
- **AI employee responsibility:** None yet (message received, not answered).
- **Engine used:** Conversation Engine (create thread + store inbound message).
- **Channel used:** Website.
- **Database write:** `conversations` (new, anonymous contact), `messages` (inbound).
- **Server action/API:** `POST /api/widget/messages` (public, rate-limited, domain-restricted).
- **Background job:** None (synchronous receipt).
- **External integration:** None.
- **Success state:** Message stored, conversation created, visitor sees "typing" state.
- **Error state:** Rate limit exceeded → widget shows "please wait" and request is rejected before reaching the database; domain not allow-listed → widget fails closed with no data written.
- **Audit event:** `conversation.created`, `message.received`.
- **Analytics event:** `conversation_started`.

## Step 7 — Lead Generation AI answers using approved knowledge

- **User action:** None (system responds).
- **AI employee responsibility:** Lead Generation AI retrieves an answer and replies.
- **Engine used:** Knowledge Engine (retrieval) → Workflow Engine (decide: answer vs. escalate) → Conversation Engine (store outbound message).
- **Channel used:** Website.
- **Database write:** `messages` (outbound, with `knowledge_entry_id` reference for traceability).
- **Server action/API:** Internal — invoked by the widget message handler, not a separate public endpoint.
- **Background job:** None (synchronous for MVP; revisit if latency requires async).
- **External integration:** Anthropic API (model call).
- **Success state:** Accurate answer delivered, sourced from an approved entry.
- **Error state:** No matching knowledge above confidence threshold → Workflow Engine routes to escalation state (Step 17) instead of guessing.
- **Audit event:** `employee_action.answered` (actor: Lead Generation AI instance).
- **Analytics event:** `question_answered`, `knowledge_confidence_score`.

## Step 8 — The visitor provides contact information

- **User action:** Visitor shares name/email/phone when asked or prompted.
- **AI employee responsibility:** Lead Generation AI requests and validates contact info; captures consent where required (e.g., marketing opt-in checkbox state from the widget).
- **Engine used:** Workflow Engine (decide when to ask), Conversation Engine (store).
- **Channel used:** Website.
- **Database write:** `contacts` (new or matched by email), `messages` (inbound), consent flag on `contacts`.
- **Server action/API:** Same widget message endpoint as Step 6.
- **Background job:** None.
- **External integration:** None.
- **Success state:** Contact captured and linked to the conversation.
- **Error state:** Invalid email format → Lead Generation AI asks again rather than saving bad data; visitor declines → conversation continues without a contact record (allowed; not every visitor becomes a lead).
- **Audit event:** `contact.captured`, `consent.recorded`.
- **Analytics event:** `contact_captured`.

## Step 9 — A lead record is created

- **User action:** None (system creates the record once intent + contact exist).
- **AI employee responsibility:** Lead Generation AI creates the lead.
- **Engine used:** Workflow Engine (decide lead is qualified to create) → Automation Engine (persist as an "approved action").
- **Channel used:** Website (source channel recorded on the lead).
- **Database write:** `leads` (linked to `contact_id`, `conversation_id`, `business_id`).
- **Server action/API:** Internal, triggered by Workflow Engine decision.
- **Background job:** None.
- **External integration:** None.
- **Success state:** Lead visible in the Leads module.
- **Error state:** Duplicate lead for the same contact within a short window → merged into existing lead rather than duplicated.
- **Audit event:** `lead.created`.
- **Analytics event:** `lead_created`.

## Step 10 — The lead is qualified

- **User action:** None (or optional human review, depending on configuration).
- **AI employee responsibility:** Lead Generation AI applies a qualification result (e.g., "qualified" / "needs follow-up") based on captured answers.
- **Engine used:** Workflow Engine (qualification decision logic).
- **Channel used:** Website (conversation continues in the same thread).
- **Database write:** `leads.qualification_status`.
- **Server action/API:** Internal.
- **Background job:** None.
- **External integration:** None.
- **Success state:** Lead has a qualification result the business can trust.
- **Error state:** Insufficient information to qualify → status set to `needs_follow_up`, not left blank.
- **Audit event:** `lead.qualified`.
- **Analytics event:** `lead_qualified`.

## Step 11 — Appointment AI offers available meeting times

- **User action:** Visitor expresses booking intent ("can I book a visit?").
- **AI employee responsibility:** Workflow Engine hands off from Lead Generation AI to Appointment AI; Appointment AI looks up availability and offers slots.
- **Engine used:** Workflow Engine (handoff decision) → Automation Engine (availability lookup, treated as an approved read action).
- **Channel used:** Website.
- **Database write:** None yet (read-only step).
- **Server action/API:** Internal availability query against `availability_rules` + existing `appointments`.
- **Background job:** None.
- **External integration:** None for MVP (internally modeled availability — see [01-CURRENT-CODEBASE-AUDIT.md](01-CURRENT-CODEBASE-AUDIT.md) §24–25 on the external-calendar decision).
- **Success state:** 2–3 concrete time options presented, in the visitor's apparent time zone.
- **Error state:** No availability in the requested window → Appointment AI offers the next available window or escalates if none exists within a configured horizon.
- **Audit event:** `employee_action.availability_offered` (actor: Appointment AI instance).
- **Analytics event:** `availability_offered`.

## Step 12 — The visitor selects a time

- **User action:** Visitor picks one of the offered slots.
- **AI employee responsibility:** Appointment AI validates the slot is still open.
- **Engine used:** Workflow Engine (re-check availability hasn't changed since offering — race condition guard).
- **Channel used:** Website.
- **Database write:** None yet (validation only).
- **Server action/API:** Internal.
- **Background job:** None.
- **External integration:** None.
- **Success state:** Slot confirmed still available.
- **Error state:** Slot was taken in the interim (double-booking race) → Appointment AI apologizes and re-offers current availability.
- **Audit event:** `employee_action.slot_selected`.
- **Analytics event:** `slot_selected`.

## Step 13 — The appointment is created

- **User action:** None (system commits the booking).
- **AI employee responsibility:** Appointment AI creates the appointment.
- **Engine used:** Automation Engine (execute the approved "create appointment" action).
- **Channel used:** Website (source channel recorded on the appointment).
- **Database write:** `appointments` (linked to `lead_id`, `contact_id`, `business_id`, chosen slot).
- **Server action/API:** Internal, executed via the Automation Engine's action layer (not a direct DB write from the employee runtime — see [05-ENGINE-CONTRACTS.md](05-ENGINE-CONTRACTS.md)).
- **Background job:** None (synchronous write); confirmation email is queued next (Step 14).
- **External integration:** None yet.
- **Success state:** Appointment row exists with status `confirmed`.
- **Error state:** Write conflict/DB failure → transaction rolled back, visitor told booking failed, Appointment AI offers to retry or escalate.
- **Audit event:** `appointment.created`.
- **Analytics event:** `appointment_created`.

## Step 14 — Confirmation email is sent

- **User action:** None.
- **AI employee responsibility:** Appointment AI's confirmation is triggered by the Workflow Engine as the next approved step after booking.
- **Engine used:** Automation Engine (send email action, with retry).
- **Channel used:** Email (outbound).
- **Database write:** `notifications` (or an email-send log row) with delivery status.
- **Server action/API:** Internal Automation Engine action.
- **Background job:** Send + retry via Resend (ratified), background job for retry on transient failure.
- **External integration:** Resend.
- **Success state:** Email delivered; delivery webhook updates status to `delivered`.
- **Error state:** Send failure → retried per policy (e.g., 3 attempts, backoff); permanent failure → surfaced to business user and logged, appointment is **not** silently left unconfirmed to the visitor (in-widget confirmation still shown, since the booking itself succeeded independent of the email).
- **Audit event:** `notification.sent`, `notification.delivery_failed` (if applicable).
- **Analytics event:** `confirmation_email_sent`.

## Step 15 — The business user sees the lead and appointment

- **User action:** Business user opens the dashboard.
- **AI employee responsibility:** None.
- **Engine used:** None (read path).
- **Channel used:** Dashboard.
- **Database write:** None (read-only).
- **Server action/API:** `GET /api/leads`, `GET /api/appointments` (tenant-scoped).
- **Background job:** None.
- **External integration:** None.
- **Success state:** Lead and appointment visible, correctly attributed to the source conversation.
- **Error state:** Query timeout/error → dashboard shows an error state, not stale/empty data presented as current.
- **Audit event:** None (a read is not an audited action).
- **Analytics event:** None.

## Step 16 — All actions appear in the audit and activity history

- **User action:** Business user (or platform admin) opens activity/audit history.
- **AI employee responsibility:** None.
- **Engine used:** None (read path over the audit logging foundation service).
- **Channel used:** Dashboard.
- **Database write:** None.
- **Server action/API:** `GET /api/audit-logs` (tenant-scoped).
- **Background job:** None.
- **External integration:** None.
- **Success state:** Every write from Steps 1–14 appears, correctly attributed and time-ordered.
- **Error state:** A missing entry for any state-changing step in this journey is treated as a shipped bug, not an acceptable gap — see [08-SECURITY-AND-TENANCY.md](08-SECURITY-AND-TENANCY.md).
- **Audit event:** N/A (this step reads the audit trail itself).
- **Analytics event:** None.

## Step 17 — Errors and human-escalation states are handled

- **User action:** Visitor asks something outside approved knowledge, or explicitly asks for a human.
- **AI employee responsibility:** Lead Generation AI (or Appointment AI) recognizes it cannot proceed confidently and escalates rather than guessing.
- **Engine used:** Workflow Engine (escalation decision) → Conversation Engine (mark conversation `escalated`) → Notifications (alert a human).
- **Channel used:** Website (or Email, symmetrically).
- **Database write:** `escalations` (reason, conversation_id), `conversations.status = escalated`.
- **Server action/API:** Internal, triggered from the same message-handling path as Step 7.
- **Background job:** Notify business user (email/dashboard).
- **External integration:** Resend (for the notification).
- **Success state:** A human is notified and can take over the conversation from the dashboard.
- **Error state:** No human available/configured to escalate to → visitor is told a clear "we'll follow up" message rather than left with silence; this is itself logged as a configuration gap for the business to fix.
- **Audit event:** `conversation.escalated`.
- **Analytics event:** `escalation_triggered`, with reason code (for later analysis of *why* Lead Generation AI couldn't handle it).

## Acceptance definition

The first production slice is "done" when all 17 steps above pass as an automated end-to-end test against a seeded demo business (see [09-IMPLEMENTATION-BACKLOG.md](09-IMPLEMENTATION-BACKLOG.md) and [10-MVP-SPRINT-PLAN.md](10-MVP-SPRINT-PLAN.md) Sprint 8), **and** the tenant-isolation test from [02-BLUEPRINT-TRACEABILITY.md](02-BLUEPRINT-TRACEABILITY.md) passes against every table touched above.
