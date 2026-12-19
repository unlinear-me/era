## Summary

- What changed and why?
- Related spec / issue / ADR: `SPEC-XXX` / `ERA-XXX` / `ADR-XXXX` (or _None_)

## Verification

- [ ] `npm run verify` passes (`lint`, `format:check`, `typecheck`, `check:cycles`, `check:docs`, `check:secrets`, `test:coverage`)
- [ ] `npm run build && npm run test:e2e` passes (if modifying UI, IPC, or windows — hidden mode by default)
- [ ] `docs/architecture.md` updated (if adding/removing IPC controllers, features, or invariants)
- [ ] Resolved spec/issue row cleaned up (if closing the final slice)

## Security & Safety Checklist

Check any sensitive surface touched by this PR (requires careful human review):

- [ ] `src/main/platform/ipcSecurity.ts` (sender authority, main-frame checks, payload validation)
- [ ] `src/preload/index.ts` or `src/shared/ipcContract.ts` (exposed renderer surface)
- [ ] `src/main/windows/` or `src/renderer/*.html` (`sandbox: true`, CSP)
- [ ] `src/main/services/updateVerification.ts` (Ed25519 signature / hash checks)
- [ ] `src/main/db/databaseSchema.ts` (`trg_logs_permanent`, data integrity)
- [ ] `src/main/sync/driveOAuthServer.ts` (OAuth callback handling)
- [ ] `.github/workflows/` (least-privilege permissions, signing secrets)
- [ ] None of the above
