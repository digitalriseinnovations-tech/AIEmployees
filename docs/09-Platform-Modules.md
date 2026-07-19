# Platform Modules

> **Purpose:** Enumerate the fixed dashboard navigation modules shared by every business, regardless of industry.
> **Scope:** Dashboard information architecture. Does not cover visual design ([13-Design-System.md](13-Design-System.md)) or the underlying engines that power each module ([03-Architecture.md](03-Architecture.md), layer 1).
> **Status:** Ratified structure, matching [`CLAUDE.md`](../CLAUDE.md)'s Platform navigation list. No module is implemented yet; each is filled in as its sprint arrives — see [17-Sprints.md](17-Sprints.md).

These are the primary navigation modules of the shared dashboard. Every business, regardless of industry, sees the same modules — what differs is the data inside them and (optionally) an industry package's configuration. See [08-Operating-Systems.md](08-Operating-Systems.md).

| Module | Purpose |
|---|---|
| **Overview** | At-a-glance summary of workforce activity: recent conversations, open leads, upcoming appointments, and any items needing human attention. |
| **AI Employees** | Browse the employee catalogue, activate/pause/configure instances — the business's workforce roster. See [06-AI-Workforce.md](06-AI-Workforce.md). |
| **Knowledge** | The approved source of truth AI Employees draw from to answer questions — documents, FAQs, policies — retrieved via the Knowledge Engine. Content here must be business-approved before an employee can use it live. Once activated, Knowledge Governance AI surfaces its suggested gaps/updates here for human approval. |
| **Channels** | Connect and manage channel adapters (Website widget, WhatsApp number, phone line, email inbox, social accounts) and bind them to employees. See [04-Channels.md](04-Channels.md). |
| **Conversations** | Every interaction an AI Employee has had with a customer, across every channel, including escalations to humans. |
| **Leads** | Captured prospects — who they are, which conversation/employee generated them, and their status. |
| **Appointments** | Requested and confirmed appointments, created by Appointment AI or a human. |
| **Reviews** | Review requests sent and reviews received/monitored by Review Management AI. |
| **Automations** | Configuration and logs for automated actions and workflows (e.g., n8n-backed flows) that aren't tied to a single conversation. |
| **Analytics** | Aggregated metrics across employees, channels, leads, and appointments — conversion, response time, escalation rate. |
| **Team** | Human users of the dashboard for this business, their roles, and permissions. Not to be confused with the AI Workforce — see [06-AI-Workforce.md](06-AI-Workforce.md). |
| **Settings** | Business profile, integrations, billing (once built), and account-level configuration. |

## Design rule

Every module operates on data scoped to the current `business_id` only, enforced at the data layer (see [10-Database.md](10-Database.md)), and respects the current user's role (see [03-Architecture.md](03-Architecture.md)). No module should require industry-specific code to function — industry differences show up as configuration/content, not as different module implementations.

## Build order

Per [`CLAUDE.md`](../CLAUDE.md), the shared dashboard shell is built early (stage 3), before the employee catalogue (stage 4). Modules are filled in as their underlying feature is built — Conversations arrives with Customer Support AI, Leads with Lead Generation AI, Appointments with Appointment AI, and so on. See [16-Roadmap.md](16-Roadmap.md) and [17-Sprints.md](17-Sprints.md).
