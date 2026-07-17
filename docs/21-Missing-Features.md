# Missing Features

> **Purpose:** Track known gaps against the current vision so nothing is silently forgotten.
> **Scope:** Known, unordered gaps. Distinct from committed sequencing ([16-Roadmap.md](16-Roadmap.md)) and speculative ideas ([23-Ideas.md](23-Ideas.md)).
> **Status:** Living tracker — currently lists only the fact that the whole product is unbuilt.

A backlog of known gaps against the vision in [01-Vision.md](01-Vision.md) and the roadmap in [16-Roadmap.md](16-Roadmap.md) — things we know we need but haven't built yet. This is distinct from [23-Ideas.md](23-Ideas.md) (speculative/optional) and [16-Roadmap.md](16-Roadmap.md) (sequenced plan) — this file is the unordered "known gap" list that feeds into both.

## How to use this file

- Add an entry as soon as a gap is identified, even if it won't be worked on soon.
- Move an entry here into [17-Sprints.md](17-Sprints.md) once it's actually being scheduled.
- Remove an entry once it's shipped — don't let this file describe the past.

## Format

```
- **[Area]** Short description of what's missing. Why it matters. (Related: links)
```

---

## Core platform (nothing built yet)

- **[Everything]** The entire product described in [16-Roadmap.md](16-Roadmap.md) is unbuilt — the repo currently contains only the default `create-next-app` scaffold plus this documentation. There is no auth, no database, no dashboard, no employee runtime, and no channel adapters yet.
