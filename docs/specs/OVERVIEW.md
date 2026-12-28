# Specs Overview

Quick index of active and planned product specifications. Start from [TEMPLATE.md](TEMPLATE.md) to create `docs/specs/<ID>.md` for each spec or slice that needs requirements, contracts, security checks, or step-by-step details. Durable architectural trade-offs live in [docs/adr/](../adr/README.md).

**Workflow**: Draft from `TEMPLATE.md` → resolve open decisions & get human sign-off (`APPROVED`) → branch from `main` per slice → implement → verify (`npm run verify`, plus `npm run build && npm run test:e2e` for UI/IPC flows) → merge to `main` → delete branch → remove completed spec files and their rows here (git history retains completed work).

## Status Key

- `DRAFT` — planned, open decisions pending sign-off
- `APPROVED` — spec signed off, ready to implement
- `IN_PROGRESS` — active branch in flight

## Active & Planned

| ID  | Kind | Priority | Status | Title | Depends On | Details |
| --- | ---- | -------- | ------ | ----- | ---------- | ------- |

_(No active specs — completed specs live in git history; durable decisions live in [docs/adr/](../adr/README.md).)_
