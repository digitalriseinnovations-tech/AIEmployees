# Engine Contracts

> **Purpose:** Define explicit, implementable contracts for the five AI Core Platform engines so employee runtimes call well-defined functions instead of reaching into each other's internals.
> **Scope:** Function-level contracts (inputs, outputs, error modes) for the MVP's needs. Full contract surface for capabilities the MVP doesn't use (e.g., Automation Engine's WhatsApp send action) is deferred and marked as such.
> **Status:** Design-complete, not implemented. Every function below is new code — see [01-CURRENT-CODEBASE-AUDIT.md](01-CURRENT-CODEBASE-AUDIT.md).

## The rule this document exists to enforce

**Workflow Engine decides. Automation Engine executes.** Every contract below is written so that violating this boundary is a visible code-review problem, not a subtle bug: the Workflow Engine's functions all return a *decision*, never perform a side effect; the Automation Engine's functions all perform exactly one already-approved side effect and never contain conditional business logic about *whether* to run.

## Knowledge Engine

| Function | Inputs | Output | Error modes |
|---|---|---|---|
| `retrieveKnowledge` | `businessId`, `query` (text), `topK` (default 3) | `{ results: [{ entryId, content, sourceLabel, confidence }] }` — empty array if nothing above threshold | Malformed query → validation error; embedding provider failure → retryable error, caller (Workflow Engine) decides whether to escalate |
| `reportMissingKnowledge` | `businessId`, `query`, `conversationId` | `{ logged: true }` | None expected — this is a best-effort log write, must never block the caller's response to the visitor |

**Contract guarantees:**
- Only returns content where `knowledge_entries.approved_at IS NOT NULL`. Draft content is never retrievable, even accidentally, regardless of similarity score.
- Always scoped to `businessId` — a query never searches across tenants.
- Returns a `confidence` score per result so the Workflow Engine can decide "answer" vs. "escalate" without the Knowledge Engine making that call itself.

**Non-goals for MVP:** No re-ranking model, no multi-source fusion, no knowledge freshness scoring (that's Knowledge Governance AI's job, deferred).

## Conversation Engine

| Function | Inputs | Output | Error modes |
|---|---|---|---|
| `createConversation` | `businessId`, `channel`, `channelConnectionId`, `contactId` (nullable) | `{ conversationId }` | Invalid channel connection → rejected before any row is written |
| `appendMessage` | `conversationId`, `senderType`, `content`, `knowledgeEntryId` (nullable) | `{ messageId }` | Conversation not found/wrong tenant → rejected |
| `attachContact` | `conversationId`, `contactId` | `{ ok: true }` | Contact belongs to a different business → rejected |
| `getConversationContext` | `conversationId` | `{ businessId, contactId, channel, messages: [...], status }` | Not found → null, never throws for a normal "no history yet" case |
| `requestEscalation` | `conversationId`, `reason` | `{ escalationId }` — sets `conversations.status = escalated`, does **not** itself notify anyone (that's an Automation Engine action triggered by the Workflow Engine's decision to escalate) | Already escalated → idempotent, returns existing `escalationId` |

**Contract guarantees:**
- Every function is channel-agnostic — no `if (channel === 'website')` branching inside the Conversation Engine. Channel-specific formatting happens in the channel adapter before/after calling these functions.
- `getConversationContext` is the single source of truth every employee runtime reads from — no employee queries `messages` directly.

## Workflow Engine

| Function | Inputs | Output | Error modes |
|---|---|---|---|
| `decideNextStep` | `employeeAssignmentId`, `conversationContext`, `latestMessage` | `{ decision: 'answer' \| 'ask_for_info' \| 'create_lead' \| 'handoff' \| 'escalate' \| 'wait', payload }` | Unrecognized state → defaults to `escalate`, never to a silent no-op |
| `evaluateCondition` | `conditionType`, `context` | `boolean` | Missing required context field → treated as `false` (fail closed, not fail open) |
| `waitForEvent` | `conversationId`, `eventType`, `timeout` | Resolves when event occurs, or `{ timedOut: true }` | Used for e.g. "wait for visitor to pick a slot" — a durable wait (Inngest step), not an in-memory `setTimeout` |
| `requiresApproval` | `actionType`, `context` | `boolean` | Defaults to `true` (fail closed) if `actionType` isn't explicitly allow-listed as auto-approved |
| `recordTransition` | `conversationId`, `fromState`, `toState`, `eventType`, `reason` | `{ workflowEventId }` — writes to `workflow_events` | Never fails silently; a failed write here must fail the whole step, since it's the audit record for what the engine decided |

**Contract guarantees:**
- **No function in this engine calls an external API, sends a message, or writes to any table except `workflow_events`.** If a Workflow Engine function needs to "do" something in the world, it returns a decision and hands off to the Automation Engine — it never performs the action itself.
- `decideNextStep`'s output `decision` values are the *only* vocabulary employee runtimes use to branch — this keeps every employee's logic expressed as "what did the Workflow Engine decide," not ad hoc conditionals scattered through employee code.

## Automation Engine

| Function | Inputs | Output | Error modes |
|---|---|---|---|
| `sendEmail` | `businessId`, `to`, `template`, `data` | `{ automationRunId, status: 'sent' \| 'queued' }` | Provider failure → retried per policy (3 attempts, exponential backoff), then `status: 'failed'`, logged |
| `createAppointment` | `businessId`, `leadId`, `contactId`, `slot` | `{ appointmentId }` or `{ conflict: true }` | Slot no longer available (race) → `conflict: true`, no row written, caller re-offers availability |
| `createLead` | `businessId`, `contactId`, `conversationId`, `sourceChannel` | `{ leadId }` | Duplicate active lead for the same contact within window → merges instead of creating a new row |
| `callExternalApi` *(generic wrapper, MVP uses none directly — placeholder for post-MVP integrations)* | `provider`, `credentialsRef`, `payload` | Provider-specific | Deferred — no MVP caller |
| `retryFailedRun` | `automationRunId` | `{ status }` | Exceeds max attempts → surfaces to business user via `notifications`, does not retry indefinitely |

**Contract guarantees:**
- Every function here writes exactly one `automation_runs` row per invocation (including retries — each attempt is its own row or an attempt-counter increment, decided at implementation time, but never silently unlogged).
- **No function in this engine decides *whether* it should run** — every caller is the Workflow Engine (or, for MVP simplicity, a Workflow Engine decision inlined at the point of call) that has already decided the action is approved. The Automation Engine trusts its caller on *whether*; it owns *how* and *whether it succeeded*.
- Idempotency: functions accept an idempotency key (`conversationId` + action type, or similar) where a retry must not double-book or double-send.

## Analytics Engine

| Function | Inputs | Output | Error modes |
|---|---|---|---|
| `recordEvent` | `businessId`, `eventName`, `properties` | `{ ok: true }` | Best-effort — must never throw in a way that breaks the caller's primary action (e.g., a failed analytics write must not roll back an appointment creation) |
| `getEmployeePerformance` | `businessId`, `employeeAssignmentId`, `dateRange` | `{ conversationsHandled, leadsCreated, escalationRate, ... }` | Empty result for no data, not an error |
| `getFunnelOutcomes` | `businessId`, `dateRange` | `{ conversationsStarted, leadsCreated, appointmentsBooked, conversionRates }` | Empty result for no data, not an error |

**Contract guarantees:**
- `recordEvent` is fire-and-forget from the caller's perspective — every other engine calls it inline at the moment of the event listed in [03-FIRST-PRODUCTION-SLICE.md](03-FIRST-PRODUCTION-SLICE.md)'s "Analytics event" column, without waiting on or depending on its result.
- Aggregation functions (`getEmployeePerformance`, `getFunnelOutcomes`) read from `usage_events` and never require a schema change in the engines that emit events — new event names are additive.

## Cross-engine sequencing example (Lead Generation AI answering a question)

```
1. Conversation Engine.appendMessage(inbound)
2. Knowledge Engine.retrieveKnowledge(query)  →  { results, confidence }
3. Workflow Engine.decideNextStep(...)         →  { decision: 'answer' | 'escalate' }
4a. If 'answer':   Conversation Engine.appendMessage(outbound)
                    Analytics Engine.recordEvent('question_answered')
4b. If 'escalate': Conversation Engine.requestEscalation(reason)
                    Workflow Engine.recordTransition(...)
                    Automation Engine.sendEmail(business notification)
                    Analytics Engine.recordEvent('escalation_triggered')
```

Note step 4b: the Workflow Engine *decided* to escalate; the Automation Engine merely *executes* the resulting notification send. No step in this sequence has an engine reaching backward to re-decide something a previous engine already resolved.
