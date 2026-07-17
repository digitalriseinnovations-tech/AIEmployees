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
