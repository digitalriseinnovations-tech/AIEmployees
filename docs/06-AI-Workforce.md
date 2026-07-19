# AI Workforce

> **Purpose:** Explain how a business assembles, manages, and grows its set of activated AI Employee instances.
> **Scope:** The business-facing "roster" layer (layer 4 in [03-Architecture.md](03-Architecture.md)). Does not define the employees themselves ([05-AI-Employees.md](05-AI-Employees.md)) or human team management (Team module, [09-Platform-Modules.md](09-Platform-Modules.md)).
> **Status:** Ratified model; no workforce management UI exists yet.

## Concept

A business's **AI Workforce** is the set of AI Employee instances it has activated, configured, and staffed across its channels — the AI equivalent of a team roster. The **AI Employees** module of the dashboard (see [09-Platform-Modules.md](09-Platform-Modules.md)) is where a business builds and manages this roster.

## Hiring (activation) flow

1. Business browses the employee catalogue (templates) — see [05-AI-Employees.md](05-AI-Employees.md).
2. Business activates an employee, creating a business-specific **instance**.
3. Business configures the instance: knowledge sources ([Knowledge module](09-Platform-Modules.md)), channels it should work on ([04-Channels.md](04-Channels.md)), and any employee-specific settings (tone, escalation contact, working hours if relevant).
4. Instance goes live; its actions start appearing in Conversations, Leads, Appointments, etc.

## Managing the workforce

- **Pausing** an instance stops it from taking new actions without deleting its configuration or history.
- **Reconfiguring** an instance (e.g., adding a channel, updating knowledge) should not require deactivating it.
- **Removing** an instance should preserve historical records it created (conversations, leads, appointments) for audit purposes — it's a personnel change, not a data deletion.

## Workforce composition over time

Early in a business's lifecycle, the workforce might just be Customer Support AI + Lead Generation AI + Appointment AI on Website, Email, WhatsApp, and Phone. As the business grows, it adds Review Management AI, then Lead Recovery AI, then Marketing Campaign AI, then Knowledge Governance AI, and so on — each hire is incremental and independent, never a forced bundle. See [05-AI-Employees.md](05-AI-Employees.md) for the full catalogue and its business-function categories.

## Relationship to industries and the marketplace

Industry packages (see [08-Operating-Systems.md](08-Operating-Systems.md)) can pre-configure a recommended starter workforce for a given business type, but the business is always free to hire, pause, or remove employees individually. Future third-party or specialized employees are expected to be discoverable and hireable the same way — see [07-Marketplace.md](07-Marketplace.md).

## Team vs. workforce

Don't confuse the AI Workforce with the **Team** module (human staff and their roles/permissions within the dashboard, see [09-Platform-Modules.md](09-Platform-Modules.md)). The AI Workforce is the business's AI employees; the Team is the business's human users of the platform. Human teammates configure, supervise, and receive escalations from the AI Workforce.
