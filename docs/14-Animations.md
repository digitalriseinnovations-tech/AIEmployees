# Animations

> **Purpose:** Set principles for when and how motion should be used, so it reinforces state changes rather than decorating the UI.
> **Scope:** Motion/transition guidance only — visual tokens live in [13-Design-System.md](13-Design-System.md).
> **Status:** Aspirational — no animation system is implemented yet. Treat this as guidance for when motion is added, not a description of current behavior.

## Purpose of motion in this product

Animation should reinforce the "workforce" mental model and communicate state changes clearly — it is not decoration. Good candidates for motion:

- An employee instance transitioning between active/paused status.
- A new conversation, lead, or escalation arriving in a list (subtle entrance, not attention-grabbing looping animation).
- A knowledge item moving from draft to approved.
- Progress within a multi-step flow (e.g., activating and configuring a new employee).

## Principles

- **Purposeful, not decorative** — every animation should communicate a state change or guide attention, not exist for polish alone.
- **Fast and interruptible** — dashboard users are busy business owners; animations should never block interaction or feel sluggish (aim for ~150–250ms for UI transitions).
- **Respect reduced motion** — honor `prefers-reduced-motion` for anything beyond essential state feedback.
- **Consistent easing** — pick one or two easing curves for the whole product rather than varying per component.

## Where NOT to animate

- Data-heavy tables/lists (Conversations, Leads, Appointments) should render fast and stay still — no animated row entrances that delay scanability for a business owner checking status quickly.
- Anything that could obscure an escalation or urgent state behind a transition.

## Implementation approach

Not yet chosen. If a library is introduced (e.g., for React), record the choice and rationale in [20-Decisions.md](20-Decisions.md); prefer CSS transitions/Tailwind's built-in animation utilities for simple cases before reaching for an animation library.
