# STEG EnergyMind — working rules

Frontend-only smart-grid demo for STEG (Tunisia): 3 roles (Client, Shift Supervisor, System Administrator), all data mock behind an adapter. No real backend, no real auth.

## Stack (v4)
- React 18 + TypeScript ~5.8 (`strict`, `noUncheckedIndexedAccess`, no `any`), Vite 6, path alias `@` → `src/`.
- Tailwind CSS v4 via `@tailwindcss/vite`; tokens live in `@theme` inside `src/index.css` (no `tailwind.config.*`).
- Zustand 5 stores, Recharts 2 via `src/components/charts/chartKit.tsx`, lucide-react icons.
- Supervisor Grid Map: custom, isolated Three.js (`three`) sculptural map of Tunisia only, with no external basemap, tiles or neighbouring countries, in its own lazy chunk. (Stage 2 migrates it from the legacy MapLibre map.)
- Demo seed data: rich, deterministic data for all 24 governorates lives only in `src/services/mock/**` and `mockAdapter.ts`, never hardcoded in UI components, so that `futureApiAdapter.ts` stays a clean swap for the real backend.
- Client Green Advisor: custom panel count, wattage, roof orientation and 0–30 kWh battery, live `IsoHouse` SVG.
- Custom EN/FR i18n (`useT()`), custom hash router, Light/Dark theme.

## Scripts
- `npm run dev` — Vite dev server.
- `npm run typecheck` — `tsc --noEmit` on app and node configs; must stay at 0 errors.
- `npm run build` — typecheck, then `vite build`.
- `npm run preview` — serve the built `dist/`.
- `npm test` — Vitest watch; `npm run test:run` — single run (jsdom; tests in `src/__tests__/`, guarding router fallback, incident count consistency/lifecycle, honest provenance).
- `npm run test:e2e` — Playwright smoke tests on `vite preview` (run `npm run build` first; first time `npx playwright install chromium`).
- CI (`.github/workflows/ci.yml`) runs verify-geo, typecheck, test:run, build and test:e2e; `deploy.yml` publishes to GitHub Pages with `VITE_BASE`.
- There is no lint script; do not invent one.

## Where things are
Full inventory: read `docs/REPO_MAP.md` only when you need a path you don't have.
- `src/main.tsx` (adapter registration), `src/App.tsx` (lazy pages, role routing)
- `src/app/navigation.ts`, `src/lib/router.ts` — sections per role, hash routes
- `src/services/` — `dataService.ts` (`IDataService`), `mockAdapter.ts`, `futureApiAdapter.ts`, `mock/*`
- `src/store/` — `useDemoStore.ts` (session, preferences, demo data, reset), `useToastStore.ts`
- `src/types/index.ts` — domain types, node states, advisor constants
- `src/i18n/` — `translations.ts`, `useT.ts`
- `src/index.css`, `src/components/{ui,shell,charts}/` — tokens and shared UI
- `src/features/client/` (Advisor in `GreenAdvisorPage.tsx` + `house/IsoHouse.tsx`)
- `src/features/supervisor/{map,grid}/` — 3D Grid Map; `src/features/admin/`, `src/features/simulation/`
- Never read: `node_modules/`, `dist/`, `package-lock.json`, `screenshots/`, `.playwright-mcp/`, `src/data/*.geojson`.

## Brownfield guardrails (non-negotiable)
- This is a working v4 app: extend it, never rebuild or replace a working flow.
- Keep the existing data flow (UI → `dataService.ts` → adapter), the role demo shell, the stores and the routing intact.
- Every UI string exists in EN, FR and AR (Arabic is RTL; use logical utilities `ms-/me-/ps-/pe-/start-/end-/text-start`, never `ml-/pl-/left-/text-left`; charts and the Three.js canvas stay `dir="ltr"`). Arabic is a draft needing native review.
- Data honesty: show only whole-house meter and grid telemetry, keep provenance badges (Measured, Estimated, Simulated, AI-Generated) truthful, and never fabricate figures or fake API behaviour.
- Area-specific rules load automatically from `.claude/rules/` when you touch those paths.

## UI snapshot
Whenever any UI layout, spacing, component, or page structure is modified, update the affected section of `UI_SNAPSHOT.md` in the same turn.
`UI_SNAPSHOT.md` is the plain-text visual blueprint of every screen used for external UI/UX review.

## Session discipline
- One feature per session.
- Plan before any edit that spans more than one file: list the files and the change, then edit.
- Delegate broad read-only lookups (finding files, tracing imports or types) to the `repo-explorer` subagent instead of reading many files yourself.
- Read large files in slices: `translations.ts`, `mockAdapter.ts`, `types/index.ts`, `index.css`.
- At the end of an implementation task, run `npm run typecheck && npm run build` once and fix any errors.
- Update `PROJECT_STATUS.md` when a phase is completed.
- Do not commit unless asked.
