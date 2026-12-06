# STEG EnergyMind — Repo Map (verified 2026-12-06)

Frontend-only demo. All data is mock data behind an adapter. No real backend, no real auth.
State and contracts: [PROJECT_STATUS.md](../PROJECT_STATUS.md). Verification: [VERIFICATION.md](../VERIFICATION.md).

## 1. Stack and scripts (`package.json`)
- **Runtime:** React 18.3, TypeScript ~5.8 (`strict`, `noUncheckedIndexedAccess`), Vite 6, Node >= 20.
- **Styling:** Tailwind CSS v4 via `@tailwindcss/vite`; tokens in `@theme` inside `src/index.css` (`--color-*: initial`). No `tailwind.config.*`.
- **State:** Zustand 5. **Charts:** Recharts 2.15 via `src/components/charts/chartKit.tsx`. **Map:** `three` 0.171 (own lazy chunk). **Icons:** lucide-react. **Fonts:** Inter and Noto Sans Arabic (fontsource).
- **Custom, no library:** i18n (`useT`), hash router, UI kit. No ESLint or Prettier; there is no lint script.
- **Scripts:** `dev`, `build` (typecheck + vite build), `preview`, `typecheck`, `test` (Vitest watch), `test:run`, `test:e2e` (Playwright).
- **Env (`.env.example`):** `VITE_DATA_SOURCE=mock|api`, `VITE_API_BASE_URL` (api only), `VITE_BASE` (build base path; GitHub Pages deploy).
- **Build config:** `vite.config.ts` has manual vendor chunks (react, charts, charts-d3, charts-utils, icons, state, three, vendor) and `chunkSizeWarningLimit: 800`.
- **Path alias:** `@` → `./src`.

## 2. Folder map
- **Root:** `index.html`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `tsconfig.json`, `tsconfig.node.json` (also covers vite/vitest/playwright configs and `e2e/`), `.env.example`, `CLAUDE.md`, `README.md`, `PROJECT_STATUS.md`, `UI_SNAPSHOT.md`, `VERIFICATION.md`.
- `.github/workflows/`: `ci.yml` (verify-geo, typecheck, test:run, build, Playwright), `deploy.yml` (GitHub Pages, `VITE_BASE`).
- `.claude/`: `agents/repo-explorer.md`, `rules/{3d-grid-map,green-advisor,protected-core,ui-styling-i18n}.md`, `skills/{bug-investigate,feature-3d-map,feature-solar,qa-audit,ui-redesign}/SKILL.md`, `launch.json`.
- `e2e/`: `fixtures.ts` (login, role switch, console-error guard), `smoke.spec.ts`.
- `scripts/`: `verify-geo.mjs`, `simplify-geo.mjs` (Douglas–Peucker for the governorate rings).
- `src/main.tsx` (adapter registration), `src/App.tsx` (lazy pages, role routing).
- `src/app/navigation.ts`: `CLIENT_SECTIONS`, `SUPERVISOR_SECTIONS`, `ADMIN_SECTIONS`, `NAV_BY_ROLE`, `DEFAULT_SECTION`, `isSectionAllowed`. Simulation is Admin-only.
- `src/lib/`: `router.ts` (safe hash parsing), `format.ts` (locale `ar-TN-u-nu-latn`), `cn.ts`, `incidents.ts` (single definition of "active"), `provenance.ts` (`effectiveProvenance`), `tierStatus.ts`.
- `src/components/shell/`: `AppShell`, `LoginScreen`, `LoginStage`, `RoleSwitcher`, `RoleAvatar`, `NotificationsMenu`, `Preferences`.
- `src/components/ui/`: `Badges`, `Button`, `Card`, `ErrorBoundary`, `Feedback`, `Form`, `Overlays`, `tones.ts`. `src/components/charts/chartKit.tsx`.
- `src/features/client/`: `ClientHome`, `ConsumptionPage`, `ConsumptionChart`, `GreenAdvisorPage`, `AssistancePage`, `EnergyReportPage`, `clientUtils.ts`, `consumption/{CalendarHeatmap,TimelineChart,analysis}`, `house/IsoHouse.tsx`.
- `src/features/supervisor/`: `CapacityPage`, `IncidentsPage`, `IncidentDetailPage`, `DecisionBar`, `RequestReplyPanel`, `incidentUi.tsx`.
  - `grid/`: `GridPage`, `GridPanels`, `GridSearch`, `HouseDrawer`, `NodeHoverCard`.
  - `map/` (five-level Tunisia map; Three.js only, no basemap): `TunisiaGridMap.tsx` (React shell, HUD, labels), `gridScene.ts` (lazy engine: national scene, ladder camera), `tierGeo.ts` (2D Voronoi geometry), `tierLayer.ts` (L3/L4 layer), `streetDiorama.ts` (L5), `cameraFlight.ts` (flight maths), `regionUnion.ts`, `mapGeo.ts`, `mapMeta.ts`, `mapTheme.ts`, `TierOverview.tsx`, `UrgentIncidents.tsx`.
- `src/features/admin/`: `PipelinePage`, `MonitoringPage`, `AuditPage`. `src/features/simulation/`: `SimulationPage`, `CsvImportCard`, `ScenarioCard`.
- `src/services/`: `dataService.ts` (`IDataService`, registry), `mockAdapter.ts`, `futureApiAdapter.ts` (all methods reject `not_implemented`), `mock/{baseline,csv,energyModel,narratives,random,regions,stegTariff,tiers,topology}.ts`.
- `src/store/`: `useDemoStore.ts` (persist key `steg-energymind-demo`, `STORE_SCHEMA_VERSION = 3`), `useToastStore.ts`. `src/hooks/`: `useDataQuery`, `useDebouncedValue`, `useMediaQuery`.
- `src/i18n/`: `translations.ts` (EN + FR; `fr` typed `Record<TranslationKey,string>`), `ar.ts` + `ar.part1-4.ts` (Arabic draft), `GLOSSARY_AR.md`, `useT.ts`.
- `src/__tests__/`: `router`, `incidents`, `i18n`, `energyModel` tests.
- `src/types/index.ts`: domain types, node states, advisor constants, `LANGUAGES`.
- `src/data/`: `tunisiaGovernorates.geojson` (source, never read into context), `tunisiaSimplified.json` (generated).

## 3. Protected core
See `.claude/rules/protected-core.md`. In short: `dataService.ts` is the only data boundary (adapters imported only by `main.tsx`); `useDemoStore.ts` shape changes bump the schema version; the Client → Supervisor loop (anchored on `house_01` in Ariana) stays intact; routing via `navigation.ts` and `router.ts`; three fixed demo accounts.

## 4. Glob paths by area
- **UI, styling, i18n:** `src/index.css`, `src/components/**`, `src/features/**/*.tsx`, `src/i18n/**`, `UI_SNAPSHOT.md`.
- **3D map:** `src/features/supervisor/map/**`, `grid/**`, `src/services/mock/{tiers,regions,topology}.ts`, `src/data/tunisiaSimplified.json`, `scripts/*.mjs`, `--map-*` tokens.
- **Advisor:** `GreenAdvisorPage.tsx`, `house/**`, `solarEstimate` in `mockAdapter.ts`, advisor constants in `types/index.ts`, `mock/stegTariff.ts`.
- **Services and state:** `src/services/**`, `src/store/**`, `src/main.tsx`, `src/App.tsx`, `src/app/**`, `src/lib/**`.
- **Tests and CI:** `src/__tests__/**`, `e2e/**`, `.github/workflows/**`, `playwright.config.ts`, `vitest.config.ts`.
- **Never read:** `node_modules/`, `dist/`, `.git/`, `package-lock.json`, `src/data/*.geojson`, `screenshots/**`, `.playwright-mcp/**`, `playwright-report/`, `test-results/`.

## 5. Large files (read in slices)
`src/i18n/translations.ts`, `src/services/mockAdapter.ts`, `src/types/index.ts`, `src/index.css`, `src/features/supervisor/map/gridScene.ts`.
