# Architecture Decision Records (ADRs)

ADRs capture durable, high-leverage technical decisions—why one architecture or trade-off was chosen over alternatives—so engineers and coding agents do not re-litigate settled choices or break hidden invariants.

Unlike active specs in `docs/specs/` (which are removed once merged), ADRs stay in the repository until explicitly superseded.

## When to Write an ADR

Write an ADR when a change affects:

- Process boundaries, IPC contracts, or Electron security posture
- Database schema invariants, sync conflict resolution, or backup/recovery design
- Cross-cutting dependencies, build/packaging, or release-signing mechanics
- Non-obvious trade-offs where future contributors might otherwise reverse the decision

## Naming & Workflow

1. Copy [TEMPLATE.md](TEMPLATE.md) to `docs/adr/XXXX-short-kebab-title.md` (next 4-digit number).
2. Review alternatives and trade-offs with a human owner before setting status to `ACCEPTED`.
3. Add a row to the index below.
4. When a decision changes, create a new ADR and mark the old one `SUPERSEDED by ADR-XXXX`.

## Index

| ID       | Status     | Title                                                                                                      | Date       |
| -------- | ---------- | ---------------------------------------------------------------------------------------------------------- | ---------- |
| ADR-0001 | `ACCEPTED` | [Permanent Logs Trigger and Single Baseline Schema](0001-permanent-logs-and-baseline-schema.md)            | 2026-12-19 |
| ADR-0002 | `ACCEPTED` | [Typed IPC Contract, Sender Authority, and Renderer Sandboxing](0002-ipc-contract-and-sender-authority.md) | 2026-12-19 |
| ADR-0003 | `ACCEPTED` | [Ed25519-Signed In-App Updates with Hash Binding](0003-ed25519-signed-updates.md)                          | 2026-12-19 |
| ADR-0004 | `ACCEPTED` | [Hidden, Isolated End-to-End Test Harness](0004-hidden-isolated-e2e-harness.md)                            | 2026-12-19 |
| ADR-0005 | `ACCEPTED` | [MAD Link File and Paste Contract](0005-mad-link-file-contract.md)                                         | 2026-12-28 |
