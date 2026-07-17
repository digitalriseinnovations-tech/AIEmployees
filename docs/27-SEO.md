# SEO

> **Purpose:** Set direction for search-engine visibility of the public marketing site once it exists.
> **Scope:** Public marketing site only — not the authenticated dashboard product, which is not meant to be publicly indexed.
> **Status:** Aspirational — there is no marketing site or public-facing content yet beyond the default Next.js scaffold page. This document sets direction for when one is built (see [28-Marketing.md](28-Marketing.md)).

## Scope

SEO applies to the **public marketing site** (digitalrise's own website promoting the platform), not the authenticated dashboard product, which is not meant to be publicly indexed.

## Priorities once a marketing site exists

- **Positioning-led content**: pages built around the "AI Workforce Platform" / "AI Employees" framing from [01-Vision.md](01-Vision.md) and [15-Brand.md](15-Brand.md) — e.g., a page per employee (Customer Support AI, Appointment AI, etc.) explaining its responsibility, similar to how the product itself is organized.
- **Industry landing pages** (once industry packages exist, see [08-Operating-Systems.md](08-Operating-Systems.md)) targeting search intent like "AI receptionist for [industry]" — content only, never a separate app or subdomain per industry.
- **Technical basics**: correct meta titles/descriptions, semantic HTML, sitemap, and fast load times using Next.js's built-in optimization (already scaffolded via `next/font`, image optimization, etc.).

## What not to do

- Don't build SEO-driven pages before there's a real product to point them at — premature marketing content without substance behind it undermines trust.
- Don't fragment SEO authority across industry-specific subdomains or separate sites; keep everything under one domain per [02-Core-Principles.md](02-Core-Principles.md) rule 2's spirit of "one shared platform."

## Ownership

SEO strategy execution belongs with marketing ([28-Marketing.md](28-Marketing.md)); this file only tracks the technical/structural implications for the codebase (routing, metadata, sitemap generation).
