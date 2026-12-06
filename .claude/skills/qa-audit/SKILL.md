---
name: qa-audit
description: Audit the current uncommitted changes for type, build, i18n, theme, responsive and snapshot regressions before a commit.
disable-model-invocation: true
---

# /qa-audit

Audit only; fix nothing unless asked. Report findings as a short list ranked by severity, each with file and line.

1. Scope: `git status --short` and `git diff --stat`, then read `git diff` for the changed source files (skip lockfiles, GeoJSON and images).
2. Types and build: run `npm run typecheck`, then `npm run build`. Report errors verbatim and any new chunk-size warning.
3. EN/FR parity: confirm `fr` in `src/i18n/translations.ts` still type-checks as complete, then grep the diff for keys used through `t('…')` that are missing from `translations.ts`, and for keys added but never used.
4. Hardcoded values: grep changed `.tsx`/`.ts` files for `#[0-9a-fA-F]{3,8}\b`, `rgb(`, `hsl(` and for user-visible string literals in JSX.
5. Guardrails: changed components import no adapter directly; no new `any`; no tariffs, prices or payback text; provenance badges still match the data source.
6. Checklist in the browser for each changed screen:
   - [ ] Light and Dark
   - [ ] EN and FR (no truncated or overflowing labels)
   - [ ] 1440px desktop and 390px phone, no horizontal overflow, targets ≥ 44px
   - [ ] keyboard focus visible, reduced motion respected
   - [ ] no console errors
7. `UI_SNAPSHOT.md`: every changed screen's section reflects the new layout; `PROJECT_STATUS.md` mentions the phase.
8. End with a verdict: ready to commit, or the blocking items.
