# Specs Overview

Quick index of active and planned product specifications. Start from [TEMPLATE.md](TEMPLATE.md) to create `docs/specs/<ID>.md` for each spec or slice that needs requirements, contracts, security checks, or step-by-step details. Durable architectural trade-offs live in [docs/adr/](../adr/README.md).

**Workflow**: Draft from `TEMPLATE.md` → resolve open decisions & get human sign-off (`APPROVED`) → branch from `main` per slice → implement → verify (`npm run verify`, plus `npm run build && npm run test:e2e` for UI/IPC flows) → merge to `main` → delete branch → remove completed spec files and their rows here (git history retains completed work).

## Status Key

- `DRAFT` — planned, open decisions pending sign-off
- `APPROVED` — spec signed off, ready to implement
- `IN_PROGRESS` — active branch in flight

## Active & Planned

| ID       | Kind    | Priority | Status     | Title                                                 | Depends On             | Details                    |
| -------- | ------- | -------- | ---------- | ----------------------------------------------------- | ---------------------- | -------------------------- |
| SPEC-001 | Feature | `P0`     | `APPROVED` | Recall schedule that keeps going and reacts to misses | _None_                 | [SPEC-001.md](SPEC-001.md) |
| SPEC-002 | Feature | `P1`     | `APPROVED` | Recall question at check-in                           | _None_                 | [SPEC-002.md](SPEC-002.md) |
| SPEC-003 | Feature | `P1`     | `APPROVED` | MAD link (shared learning folder)                     | `SPEC-001`             | [SPEC-003.md](SPEC-003.md) |
| SPEC-004 | Feature | `P2`     | `APPROVED` | Delayed recall comparison                             | `SPEC-001`, `SPEC-003` | [SPEC-004.md](SPEC-004.md) |
| SPEC-005 | Feature | `P2`     | `APPROVED` | Import from MAD (paste box for web users)             | `SPEC-001`, `SPEC-003` | [SPEC-005.md](SPEC-005.md) |
| SPEC-006 | Feature | `P1`     | `APPROVED` | Next lessons, quick fixes and proof of learning       | `SPEC-001`, `SPEC-003` | [SPEC-006.md](SPEC-006.md) |
