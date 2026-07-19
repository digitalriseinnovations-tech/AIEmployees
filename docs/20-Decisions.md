# Decisions

> **Purpose:** Permanent, dated record of non-obvious technical, product, or process decisions.
> **Scope:** Every decision that changes how the platform is architected, named, sequenced, or governed. Not a place for in-progress discussion — see [23-Ideas.md](23-Ideas.md) for that.
> **Status:** Living log — append-only in spirit; never delete a past entry, only add corrections as new entries.

An architecture decision record (ADR) log. Add a new entry any time a non-obvious technical, product, or process choice is made — especially ones later readers (human or AI) would otherwise have to reverse-engineer from code. Newest entries at the top.

## Template

```
## YYYY-MM-DD — Short decision title

**Context:** What problem or question prompted this decision.
**Decision:** What was decided.
**Alternatives considered:** What else was on the table, and why it lost.
**Consequences:** What this makes easier/harder going forward. Link related docs.
```

---

## 2026-07-18 — Blueprint v1.1: frozen architecture, employee catalogue, channel scope, engine boundaries

**Context:** A proposed evolution of the architecture (AI Core Platform, an "AI Skills" layer, a trimmed employee list, named social channels, split Workflow/Automation engines) was reviewed. The review found one real contradiction — the proposal drew AI Skills as a public architecture layer while the stated intent was for skills to remain internal — and several open points (whether Lead Recovery AI/Marketing Campaign AI were being cut, what Knowledge AI's distinct responsibility was, whether Mobile/Social channels were intentionally dropped, and how Workflow Engine differs from Automation Engine). The product owner resolved every open point. This entry freezes those resolutions as **Blueprint v1.1**, superseding the equivalent parts of the prior entry below where they conflict (employee names/count, the "Infrastructure Engines" label, and the WhatsApp/Phone-deferred channel framing).
**Decision:**
1. **AI Skills is not a layer.** The public architecture is frozen at six layers: **AI Core Platform → Channels → AI Employees → AI Workforce → Marketplace → Industry Operating Systems**. Reusable internal capabilities/tools/workflow steps an employee uses are implementation detail documented inside that employee's technical model in [05-AI-Employees.md](05-AI-Employees.md) — never a public layer, never independently installable, never a standalone Marketplace listing.
2. **Layer 1 renamed** from "Infrastructure Engines" to **AI Core Platform**, and split into two kinds of building block: five **engines** (Knowledge, Workflow, Conversation, Automation, Analytics) that make domain decisions, and ten **foundation services** (authentication, authorization, business memberships, multi-tenant data isolation, audit logging, secrets and integration credentials, notifications, usage metering, error monitoring, security controls) that don't. See [03-Architecture.md](03-Architecture.md).
3. **Workflow Engine vs. Automation Engine boundary fixed:** the Workflow Engine owns sequencing, conditions, workflow state, waiting periods, approval steps, human handoff, and retry/fallback logic — it *decides what happens next*. The Automation Engine owns execution of already-approved external actions (send email, send WhatsApp message, create calendar event, update CRM, trigger n8n, send notifications, call external APIs) — it *executes the approved action*. These must never be merged.
4. **Employee catalogue is seven, grouped by business function:** Sales (Lead Generation AI, Lead Recovery AI), Operations (Appointment AI), Customer Experience (Customer Support AI, Review Management AI — renamed back from "Review AI"), Marketing (Marketing Campaign AI), Knowledge (**Knowledge Governance AI**, new). Lead Recovery AI and Marketing Campaign AI were never removed from the actual catalogue in this repo (only the externally proposed diagram omitted them) and are explicitly confirmed to remain first-class, independently installable employees — not skills, not merged into another employee.
5. **Knowledge Governance AI's responsibility defined**, distinct from the shared Knowledge Engine: identify missing knowledge, detect stale or conflicting information, suggest FAQ and content updates, monitor source freshness, submit suggested changes for human approval, and report knowledge coverage and usage. The Knowledge Engine performs retrieval for every employee; only Knowledge Governance AI is responsible for the quality of what's in it.
6. **Channel scope corrected:** Website, Email, WhatsApp, and Phone are all **v1-scope** channels (WhatsApp and Phone are no longer deferred). SMS, Instagram, Facebook Messenger, Google Business, and mobile application surfaces are deferred until after the v1 journey works. Specific platform adapters only — no generic "social media" adapter. Mobile application was not intentionally dropped from scope; it's retained as a deferred, named surface.
7. **Marketplace taxonomy defined** as browsing/filtering categories only, not architecture layers: Sales, Marketing, Customer Experience, Operations, Knowledge, with HR, Finance, and Compliance planned as future categories. See [07-Marketplace.md](07-Marketplace.md).
8. Marketplace remains sequenced before Industry Operating Systems in [16-Roadmap.md](16-Roadmap.md), consistent with the prior entry.
**Alternatives considered:** Treating skills as a lightweight public sub-layer "for documentation purposes only" — rejected as unworkable in practice; a layer that's drawn but claimed not to count as a layer inevitably gets treated as one by the next reader. Cutting Lead Recovery AI/Marketing Campaign AI to simplify the v1 catalogue — explicitly rejected by the product owner; they remain catalogued (though still deferred in *build order*, per [16-Roadmap.md](16-Roadmap.md)).
**Consequences:** [03-Architecture.md](03-Architecture.md), [04-Channels.md](04-Channels.md), [05-AI-Employees.md](05-AI-Employees.md), [16-Roadmap.md](16-Roadmap.md), and `CLAUDE.md` are updated to match. Any future doc, diagram, or code that draws AI Skills as a peer of Channels/Employees, that omits Lead Recovery AI or Marketing Campaign AI from the catalogue, or that treats WhatsApp/Phone as deferred, is a regression against this decision.

## 2026-07-18 — Documentation audit: employee catalogue realignment, layer model, roadmap ordering

**Context:** A full documentation audit found that `CLAUDE.md`'s own "Initial AI Employees" list contradicted its own "Important product distinction" rule (an employee is a responsibility, a channel is a medium) by naming "WhatsApp AI" and "Phone AI" as employees, and by giving "Email Enquiry AI" a channel name. [05-AI-Employees.md](05-AI-Employees.md) had flagged this as an open question rather than resolving it. Separately, the roadmap listed the Marketplace after Industry Operating Systems, and the architecture docs had no explicit layer separating platform-internal services (knowledge storage, conversation handling, automation/logging) from customer-facing concepts.
**Decision:**
1. Replaced the employee catalogue with six responsibility-only employees: **Customer Support AI**, **Lead Generation AI** (new — split out of what was implicitly part of Customer Support AI's job), **Appointment AI**, **Review AI** (renamed from Review Management AI), **Lead Recovery AI**, **Marketing Campaign AI**. Removed WhatsApp AI and Phone AI as employees; WhatsApp and Phone remain channels only. Folded Email Enquiry AI into Customer Support AI (Email is a channel binding, not a separate role).
2. Adopted an explicit six-layer architecture model — **Infrastructure Engines → Channels → AI Employees → AI Workforce → Marketplace → Industry Operating Systems** — documented in [03-Architecture.md](03-Architecture.md), so platform-internal services are never conflated with customer-facing employees or channels.
3. Reordered the post-v1 roadmap in [16-Roadmap.md](16-Roadmap.md) so the Marketplace is listed before Industry Operating Systems, matching the existing file numbering ([07-Marketplace.md](07-Marketplace.md) before [08-Operating-Systems.md](08-Operating-Systems.md)) and the fact that Industry Operating Systems are themselves packaged using the Marketplace/employee-template mechanism.
4. Updated `CLAUDE.md`'s employee list, customer journey, and development sequence to match, and added a "Required reading before coding" section naming [00-START-HERE.md](00-START-HERE.md), [03-Architecture.md](03-Architecture.md), [16-Roadmap.md](16-Roadmap.md), [17-Sprints.md](17-Sprints.md), and this file.
**Alternatives considered:** Keeping WhatsApp AI/Phone AI as thin "channel-flavored" employees that just proxy to the real responsibility employee — rejected because it re-introduces the exact ambiguity [02-Core-Principles.md](02-Core-Principles.md) rule 3 exists to prevent, and would require every future channel (a new social network, a new messaging app) to also get its own employee.
**Consequences:** Any future doc or code that names an employee after a channel, or a channel after a responsibility, is a bug against this decision. `employee_templates`/`employee_instances` in [10-Database.md](10-Database.md) should seed exactly these six templates. The Sprint 4 and Sprint 6/7 exit criteria in [17-Sprints.md](17-Sprints.md) now reference Customer Support AI and Lead Generation AI by name.

## 2026-07-18 — Established the docs/ structure

**Context:** The project had only root-level `CLAUDE.md`/`AGENTS.md` rules and no structured documentation for vision, architecture, product model, or process.
**Decision:** Created a numbered `docs/` folder (00–30) covering vision, principles, architecture, product model, technical design, brand/roadmap, living trackers, and go-to-market — cross-linked, and explicitly subordinate to `CLAUDE.md`/`AGENTS.md` for any conflicting rule.
**Alternatives considered:** A single monolithic README; a wiki outside the repo. Rejected both — numbered files in-repo stay versioned with the code and are easy for both humans and AI agents to navigate in order.
**Consequences:** Future decisions, bugs, ideas, and missing features should be logged in [21-Missing-Features.md](21-Missing-Features.md), [22-Bugs.md](22-Bugs.md), [23-Ideas.md](23-Ideas.md) respectively rather than left implicit in conversation history.
