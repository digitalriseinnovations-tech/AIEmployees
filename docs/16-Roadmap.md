# Roadmap

> **Purpose:** Define the v1 milestone, the phased build sequence to reach it, and what comes after — in the correct order.
> **Scope:** Sequencing and scope decisions only. Concrete sprint breakdown lives in [17-Sprints.md](17-Sprints.md); the six-layer architecture those phases build lives in [03-Architecture.md](03-Architecture.md).
> **Status:** Active — this is the current source of truth for what gets built next. Nothing described here is implemented yet.

## Guiding constraint

Per [`CLAUDE.md`](../CLAUDE.md), Review AI, Lead Recovery AI, Marketing Campaign AI, WhatsApp/Phone channel integrations, the Marketplace, Industry Operating Systems, and billing are explicitly **out of scope** until the first customer journey below works end to end. Do not pull these forward regardless of how tempting a shortcut looks.

## The first customer journey (the v1 milestone)

```
Website visitor
   → Customer Support AI
   → answers from approved business knowledge
   → conversation stored
   → Lead Generation AI captures the lead
   → appointment intent identified
   → Appointment AI collects details
   → appointment request created
   → confirmation email sent
   → business notified
   → conversation, lead, and appointment visible in the dashboard
```

Everything on the roadmap before this milestone exists to make this journey real; everything after it builds outward from a working core.

## Phased development sequence

1. **Architecture and database design** — see [03-Architecture.md](03-Architecture.md), [10-Database.md](10-Database.md)
2. **Authentication and business onboarding**
3. **Shared dashboard shell** — see [09-Platform-Modules.md](09-Platform-Modules.md)
4. **AI Employee catalogue** — see [05-AI-Employees.md](05-AI-Employees.md)
5. **Knowledge system** — see [09-Platform-Modules.md](09-Platform-Modules.md)
6. **Customer Support AI**
7. **Lead Generation AI**
8. **Appointment AI**
9. **Email notifications**
10. **Analytics and testing**

## After v1

Once the first journey works and is stable in production, build outward in this order:

1. **Marketplace** (see [07-Marketplace.md](07-Marketplace.md)) — the discovery/distribution mechanism and stable employee-template contract.
2. **Industry Operating Systems** (see [08-Operating-Systems.md](08-Operating-Systems.md)) — packaged industry configurations, built on top of the Marketplace mechanism from step 1.
3. **Additional channels**: WhatsApp, Phone (see [04-Channels.md](04-Channels.md))
4. **Additional employees**: Review AI, Lead Recovery AI, Marketing Campaign AI (see [05-AI-Employees.md](05-AI-Employees.md))
5. **Billing**

The Marketplace must come before Industry Operating Systems because an Industry Operating System is packaged and distributed *using* the Marketplace mechanism — see [03-Architecture.md](03-Architecture.md) (layers 5–6) and [20-Decisions.md](20-Decisions.md).

Long-horizon thinking beyond this lives in [30-Future-Vision.md](30-Future-Vision.md).

## Sprint-level breakdown

See [17-Sprints.md](17-Sprints.md) for how these phases are being cut into concrete sprints, and [24-Release-Checklist.md](24-Release-Checklist.md) for what "ready to ship the v1 journey" actually requires.
