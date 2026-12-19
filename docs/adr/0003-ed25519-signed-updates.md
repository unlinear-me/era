# ADR-0003: Ed25519-Signed In-App Updates with Hash Binding

- **Status**: `ACCEPTED`
- **Date**: 2026-12-19
- **Related Spec / Issue**: _None_

## Context

Auto-updating desktop software executes downloaded installers with the user's OS privileges. Relying only on HTTPS or unsigned checksums leaves users vulnerable to compromised release metadata, swapped assets, or downgrade/replay attacks (serving an older valid binary as a newer version).

## Decision

1. **Mandatory Ed25519 verification**: Bake `UPDATE_PUBLIC_KEY` (base64 SPKI) into release builds via `electron.vite.config.ts`. In `src/main/services/updateVerification.ts`, `assertUpdateMatches` requires a valid detached Ed25519 `.sig` signature before any update can be installed; builds without a public key refuse to install updates.
2. **Version and asset-name binding**: Sign `era-update-v1\n<version>\n<assetName>\n<sha512>\n` (`signedMessage`) so a validly signed older build cannot be replayed under a newer version tag or renamed asset.
3. **Defense-in-depth checks**: Enforce `isTrustedDownloadUrl` (`https://github.com/unlinear-me/era/releases/download/...`), `isSafeAssetName` (blocks path traversal / `..`), exact byte size, `MAX_METADATA_BYTES` (64 KB) on `latest*.yml` / `.sig` fetches, and SHA-256 / SHA-512 verification.
4. **CI signing isolation**: In `.github/workflows/release.yml`, write `UPDATE_SIGNING_KEY` to runner temp storage with mode `0600`, remove it in an `if: always()` step, verify every platform installer has a matching `.sig` before publishing, and require the GitHub `release` environment gate before publishing the draft.

## Alternatives Considered

- **SHA-256 / SHA-512 checksums from GitHub releases alone**: Rejected because an attacker who modifies a release asset can also replace `latest*.yml` or release metadata.
- **OS code-signing certificates only**: Rejected as sole verification because Windows and Linux builds remain unsigned during early development; Ed25519 provides consistent cross-platform integrity independently of platform CA certificates.

## Consequences

- **Positive**: Tampered, unsigned, mismatched, or replayed installers are rejected before execution across Windows, macOS, and Linux.
- **Negative / Risks**: Rotating or losing `UPDATE_SIGNING_KEY` breaks auto-updates for already-installed clients, and unsigned dev builds cannot self-update.
- **Follow-ups / Guardrails**: `tests/unit/updateVerification.test.ts` and `tests/integration/update.test.ts` test valid, tampered, unsigned, oversized, and replayed update cases; `.github/workflows/release.yml` enforces signature presence and manual publish gating.
