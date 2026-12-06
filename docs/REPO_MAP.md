# STEG EnergyMind — Repo Map (verified 2026-12-06)

Frontend-only demo. All data is mock data behind an adapter. There is no real backend, no real auth and no test runner.

## 1. Stack and scripts (from `package.json`)
- **Runtime:** React 18.3, react-dom 18.3, TypeScript ~5.8 (`strict`, `noUncheckedIndexedAccess`), Vite 6.3 (`@vitejs/plugin-react`), Node >= 20.
- **Styling:** Tailwind CSS v4 via `@tailwindcss/vite`. There is no `tailwind.config.*`; tokens live in `@theme` inside `src/index.css`, which also sets `--color-*: initial`.
- **State:** Zustand 5. **Charts:** Recharts 2.15 plus a wrapper in `src/components/charts/chartKit.tsx`. **Map:** maplibre-gl 5.24 (own `maplibre` chunk in `vite.config.ts`). **Icons:** lucide-react. **Font:** @fontsource-variable/inter.
- **Not installed:** no i18n library (custom), no router library (custom hash router), no UI kit, no three.js, no test framework, no ESLint or Prettier.
- **Scripts:**
  - `dev` = `vite` (port 5173 in `vite.config.ts`; the user reviews on 5179)
  - `build` = `npm run typecheck && vite build`
  - `preview` = `vite preview`
  - `typecheck` = `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.node.json`
  - There are **no** `lint` or `test` scripts.
- **Env (`.env.example`):** `VITE_DATA_SOURCE=mock|api` and `VITE_API_BASE_URL` (used only for `api`).
- **Path alias:** `@` → `./src`.

## 2. Folder map
- **Root:** `index.html`, `vite.config.ts`, `tsconfig.json`, `tsconfig.node.json`, `.env.example`, `CLAUDE.md`, `README.md`, `PROJECT_STATUS.md`, `UI_SNAPSHOT.md`, `VERIFICATION.md`, `screenshots/` (PNG/JPG), `public/`.
- `src/main.tsx` is the entry point. It picks the adapter from `VITE_DATA_SOURCE` and calls `registerDataService`.
- `src/App.tsx` holds the lazy page imports and the role and section routing.
- `src/app/navigation.ts`:
  - Sections: `CLIENT_SECTIONS`, `SUPERVISOR_SECTIONS`, `ADMIN_SECTIONS`.
  - Navigation: `NAV_BY_ROLE`, `DEFAULT_SECTION`, `isSectionAllowed`.
- `src/lib/`: `router.ts` (`useHashRoute`, `parseHash`, `buildHash`), `format.ts` (numbers and dates), `cn.ts` (class names).
- `src/components/shell/`: `AppShell`, `LoginScreen`, `LoginStage`, `RoleSwitcher`, `RoleAvatar`, `NotificationsMenu`, `Preferences`.
- `src/components/ui/`: `Badges`, `Button`, `Card`, `Feedback`, `Form`, `Overlays`, `tones.ts`.
- `src/components/charts/chartKit.tsx`
- `src/features/client/`:
  - Pages: `ClientHome`, `ConsumptionPage`, `ConsumptionChart`, `GreenAdvisorPage`, `AssistancePage`, `EnergyReportPage`.
  - Also `clientUtils.ts`, `consumption/{CalendarHeatmap,TimelineChart}.tsx`, `consumption/analysis.ts` and `house/IsoHouse.tsx`.
- `src/features/supervisor/`:
  - Pages: `CapacityPage`, `IncidentsPage`, `IncidentDetailPage`.
  - Incident parts: `DecisionBar`, `RequestReplyPanel`, `incidentUi.tsx`.
  - `grid/`: `GridPage`, `GridPanels`, `GridSearch`, `HouseDrawer`, `NodeHoverCard`, `layout.ts`.
  - `map/`: `TunisiaGridMap.tsx`, `mapGeo.ts`, `mapTheme.ts`.
- `src/features/admin/`: `PipelinePage`, `MonitoringPage`, `AuditPage`.
- `src/features/simulation/`: `SimulationPage`, `CsvImportCard`, `ScenarioCard`. This tab is shared by the Supervisor and the Admin.
- `src/services/`:
  - `dataService.ts`: `IDataService`, `registerDataService`, `getDataService`, `DataServiceError`.
  - `mockAdapter.ts`: about 1.3k lines.
  - `futureApiAdapter.ts`
  - `mock/{baseline,csv,energyModel,narratives,random,topology}.ts`
- `src/store/`:
  - `useDemoStore.ts`: persisted under `steg-energymind-demo`, schema v2. It holds the session, preferences and demo data, plus a reset.
  - `useToastStore.ts`
- `src/hooks/`: `useDataQuery.ts`, `useDebouncedValue.ts`, `useMediaQuery.ts`.
- `src/i18n/`:
  - `translations.ts`: EN and FR; `fr` is typed `Record<TranslationKey,string>`, so missing keys fail the typecheck.
  - `useT.ts`: `useT`, `translate`, `displayPlace`.
- `src/types/index.ts`: about 900 lines. It holds the domain types, node states and the advisor constants.
- `src/data/tunisiaGovernorates.geojson`: 92 KB, geoBoundaries ADM1. **Do not read it into context.**

## 3. Protected core (visual or UI work must not break these or replace them with inline mock data)
- **Data access:**
  - `src/services/dataService.ts` is the only entry point for UI data.
  - `mockAdapter.ts` and `futureApiAdapter.ts` are imported only in `src/main.tsx`, which is verified.
- **Business logic:**
  - `src/services/mockAdapter.ts`, which includes the solar estimate and the hourly battery model.
  - `src/services/mock/*`, which includes the topology for 24 governorates and `house_01` in Ariana for the demo loop.
- **State, session and the "Reset Demo Data" action:** `src/store/useDemoStore.ts`. Reset must keep the theme and language. Bump `STORE_SCHEMA_VERSION` when the persisted shape changes.
- **Routing and role access:** `src/App.tsx`, `src/app/navigation.ts`, `src/lib/router.ts`.
- **Demo "auth":** sign-in by role (the three demo accounts) in `LoginScreen.tsx`, `RoleSwitcher.tsx` and the session in `useDemoStore.ts`. There is no real auth or credentials.
- **Contracts:** `src/types/index.ts` and the `TranslationKey` type in `src/i18n/translations.ts`.
- **Build config:** `vite.config.ts` (manual chunks, `chunkSizeWarningLimit` 1100) and `tsconfig*.json`.

## 4. Glob paths
- **UI, styling and design system:**
  - `src/index.css`
  - `src/components/ui/**`
  - `src/components/shell/**`
  - `src/components/charts/**`
  - `src/features/**/*.tsx`
  - `UI_SNAPSHOT.md`
- **3D grid map (present):**
  - `src/features/supervisor/map/**`
  - `src/features/supervisor/grid/**`
  - `src/data/*.geojson`
  - the `--map-*` tokens in `src/index.css`
- **Solar advisor (present):**
  - `src/features/client/GreenAdvisorPage.tsx`
  - `src/features/client/house/**`
  - the `solarEstimate` section of `src/services/mockAdapter.ts`
  - the advisor constants and types in `src/types/index.ts`
  - the `advisor.*` keys in `src/i18n/translations.ts`
- **Services, auth and state:**
  - `src/services/**`
  - `src/store/**`
  - `src/hooks/useDataQuery.ts`
  - `src/main.tsx`
  - `src/App.tsx`
  - `src/app/**`
  - `src/lib/router.ts`
  - `src/components/shell/{LoginScreen,RoleSwitcher}.tsx`
- **Never read (token cost):** `node_modules/`, `dist/`, `.git/`, `package-lock.json`, `src/data/*.geojson`, `screenshots/**`, `.playwright-mcp/**`, `*.map`.

## 5. Claude config: conflicts and dead or unverified items
- **Existing config:**
  - Only `CLAUDE.md`, with one rule: update `UI_SNAPSHOT.md` on any UI change.
  - There is no `.claude/` folder in the repo and no `AGENTS.md`.
  - The detailed project rules live outside the repo, in the claude.ai project instructions and in the user-level memory at `~/.claude/projects/.../memory/`.
- **Unverified assumptions in the project instructions:**
  - They describe a "clean v1 baseline", but the repo is actually past v4: there is a 3D map and a customizable advisor.
  - There is no `lint` or `test` script, so "run lint/tests" steps would fail.
  - Tailwind is v4, configured in CSS, so any `tailwind.config.js` advice does not apply.
  - The grid is no longer an "SVG Node Graph": `GraphCanvas.tsx` was deleted and replaced by the MapLibre map plus a list view.
- **Dead code:** `src/features/supervisor/grid/layout.ts` (radial and stacked graph layouts) has no importers left after the switch to MapLibre. It is safe to delete in a later cleanup.
- **Git state:** the v3 and v4 work is uncommitted on `main`. That includes the new `src/features/supervisor/map/`, `src/data/` and `RoleAvatar.tsx`, while `GraphCanvas.tsx` is staged as deleted.
- **Ports:** `vite.config.ts` sets 5173, but the reviews use 5179, which means it is started with `--port` or the default port was busy. Do not hardcode either port in docs.
- **Large files to read only in slices:**
  - `src/i18n/translations.ts` (about 1.8k lines)
  - `src/services/mockAdapter.ts` (about 1.3k lines)
  - `src/types/index.ts` (about 900 lines)
  - `src/index.css` (about 1.8k lines)
