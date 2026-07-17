# Bugs

> **Purpose:** Provide a lightweight in-repo record of known bugs until/alongside a dedicated issue tracker.
> **Scope:** Defects in implemented behavior. Missing functionality that was never built belongs in [21-Missing-Features.md](21-Missing-Features.md) instead.
> **Status:** Living tracker — empty; no application code exists yet to have bugs.

A tracker for known bugs. For anything beyond a trivial fix, prefer filing in the team's actual issue tracker if one exists (record where in [`reference` memory / project setup] once chosen) — use this file as the lightweight in-repo record in the meantime.

## How to use this file

- One entry per bug, newest at the top.
- Move to "Resolved" with the fixing commit reference once fixed — don't delete history, so patterns in recurring bugs stay visible.

## Format

```
### [Open|Resolved] Short title

**Found:** YYYY-MM-DD
**Symptom:** What happens.
**Expected:** What should happen.
**Scope:** business_id(s)/module affected, if known.
**Fix:** (once resolved) commit/PR reference.
```

---

## Open

_None yet — the codebase has no application logic beyond the default Next.js scaffold._

## Resolved

_None yet._
