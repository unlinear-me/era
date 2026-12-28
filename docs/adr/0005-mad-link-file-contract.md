# ADR-0005: MAD Link File and Paste Contract

- **Status**: Accepted
- **Date**: 2026-12-28

## Context

era and MAD (Master Anything Deeply) split responsibilities cleanly without coupling codebases or running a local server:

- MAD owns teaching, writing questions/answer keys/reasons, identifying misconceptions, and proposing next lessons and missions.
- era owns scheduling, focus timers, recall testing without AI, history, sync, and proving delayed recall.

## Decision

1. **Single-writer plain files in a user-selected folder** (opt-in, stored only locally in `sync_state`):
   - `log/<topic-slug>.jsonl`: MAD appends versioned JSON lines (`v: 1`) for `concept`, `question` (`type` or `do`), `review`, `implied`, `taught`, `regrade`, `next`, and `mission`.
   - `era/schedule.json`: era writes atomically with `linked`, `writtenAt`, `acceptNew`, per-concept `box`/`due`/`misses`/`needsFix`/`noQuestion`/`fresh`/`paused`, and `rejected` lines.
   - `era/answers.jsonl`: era writes atomically with the last 90 days of MAD answers (`said`, `sure`, `mode`, `retry`, `flagged`) and mission reports. Non-MAD items, general logs, and work tasks are never written.
2. **Untrusted input boundaries**: regular files only (no symlinks escaping the folder), 200 files / 5 MB per file / 16 KB per line limits, strict slug/concept/length/range validation, plain-text rendering only.
3. **Web paste format (`MAD v1`)**: `MAD v1 | slug | title | date` header followed by markdown concept table rows, `Q |` question lines, and `R |` answer lines (<= 100 KB, <= 500 lines), reusing the same import pipeline with date-independent IDs so repeats never duplicate records.
4. **Windows lock safety**: writes go to a temp file and retry atomic rename (`EPERM`/`EACCES`/`EBUSY`) without falling back to in-place writes.

## Consequences

- Desktop and web users share the exact same schedule and learning records in era.
- Breaking format changes must bump `v` in both repositories together.
- Syncing Drive keeps imported items/questions/reviews/offers consistent across devices; the folder link itself stays device-local.
