# Design System

> **Purpose:** Set conventions for tokens and reusable components before real UI screens are built.
> **Scope:** Visual language and component boundaries. Does not cover interaction patterns ([12-UI-UX.md](12-UI-UX.md)) or motion ([14-Animations.md](14-Animations.md)).
> **Status:** No design tokens or component library exist yet beyond the default `create-next-app` + Tailwind scaffold. This document sets conventions to follow as UI is built, per [12-UI-UX.md](12-UI-UX.md).

## Foundation

- **Styling**: Tailwind CSS (already installed). Prefer Tailwind utility classes over ad hoc CSS; extract a component when a pattern repeats three or more times rather than pre-building a component library speculatively.
- **Component boundary**: shared, reusable UI (buttons, cards, badges, modals) lives in a common components directory used by every module — never duplicated per industry package.

## Tokens (to define before the first real UI screens are built)

- **Color**: a small semantic palette (brand/primary, success, warning, danger, neutral surfaces) rather than raw Tailwind colors sprinkled through screens. Status colors matter especially for employee status (active/paused) and escalation states.
- **Typography**: one type scale, reused across dashboard and marketing site ([28-Marketing.md](28-Marketing.md)) unless there's a deliberate reason to diverge.
- **Spacing**: rely on Tailwind's default spacing scale rather than inventing a parallel one.

## Recurring components anticipated by the product model

- **Employee card** — used in the catalogue and in a business's workforce roster ([06-AI-Workforce.md](06-AI-Workforce.md)); needs a consistent visual language for status (active/paused), responsibility, and bound channels.
- **Channel badge/icon set** — consistent iconography for Website, Mobile, Email, WhatsApp, Phone, Social ([04-Channels.md](04-Channels.md)), reused anywhere a channel is referenced (Channels module, Conversations, Employee cards).
- **Conversation bubble** — channel-agnostic message rendering, since a conversation view must look the same regardless of originating channel ([12-UI-UX.md](12-UI-UX.md)).
- **Escalation flag** — a single, consistent visual treatment used everywhere an escalated conversation surfaces.
- **Status badge** — active/paused/draft/approved, reused across employees, knowledge items, and channels.

## Brand alignment

Design tokens should trace back to [15-Brand.md](15-Brand.md) once brand direction (colors, tone, logo) is set — don't hard-code a palette here that hasn't been reconciled with brand.

## When choices get made

Record concrete decisions (exact palette, font choice, component library vs. hand-rolled) in [20-Decisions.md](20-Decisions.md) so this file can be updated to reflect what's actually implemented rather than staying purely aspirational.
