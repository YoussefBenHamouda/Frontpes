# STEG EnergyMind / Sypen — Smart-grid demo

A frontend-only demo of a smart-grid and household energy-monitoring platform for STEG (Tunisia).
All data comes from deterministic mock data behind an adapter, so a Python/FastAPI backend can
be connected later without touching UI components. Languages: English, Français, العربية (RTL;
the Arabic text is a draft that needs native review).

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
npm run typecheck    # strict TypeScript, 0 errors expected
npm run test:run     # Vitest unit tests (jsdom)
npm run build        # typecheck + production build into dist/
npm run preview      # serve the production build
npm run test:e2e     # Playwright smoke tests (needs `npm run build` first)
```

Requires Node.js 20 or newer. First e2e run: `npx playwright install chromium`.

## Demo accounts (one click, no password)

| Account | Role | Portal |
|---|---|---|
| Youssef Trabelsi | Client | Home, consumption, Green Energy Advisor, assistance, energy report |
| Amine Ben Salem | Shift Supervisor | 3D five-level Grid Map, capacity curve, incidents and decisions |
| Sarra Mansouri | System Administrator | AI pipeline, platform monitoring, audit logs, test & simulation |

Test & Simulation is Admin-only; a Supervisor opening `#/simulation` is redirected to `#/grid`.
Switch accounts from the avatar menu in the top bar. **Try the live loop:** report a problem as
Youssef, switch to Amine (Incidents → open it → Dispatch or Resolve with a note), then switch back
to Youssef to see the status and the note. Open two tabs to watch the update arrive live.

## Data source and honesty

`src/main.tsx` registers the adapter:

- default / `VITE_DATA_SOURCE=mock`: deterministic mock data persisted in `localStorage`
- `VITE_DATA_SOURCE=api` + `VITE_API_BASE_URL=…`: `futureApiAdapter.ts` (a stub that rejects with
  `not_implemented`, rendered as a clean error state)

Copy `.env.example` to `.env.local` to change this. Every number is demo data. The "Measured"
badge appears only when the active service is a real API (`kind === 'api'`); with the mock adapter
it renders "Simulated". Incident counts everywhere derive from the persisted incidents.

## Quality gates

| Command | What it checks |
|---|---|
| `node scripts/verify-geo.mjs` | 24 governorates and 7 dispatch regions form valid geometry |
| `npm run typecheck` | app, node and e2e configs, strict, no `any` |
| `npm run test:run` | router, incident consistency and lifecycle, i18n completeness (en/fr/ar), solar model, tariff constants |
| `npm run build` | typecheck + Vite production build |
| `npm run test:e2e` | Playwright on `vite preview`: every route for 3 roles, role guards, malformed hash, the live client→supervisor loop, HUD vs Incidents count |

`.github/workflows/ci.yml` runs all of these on every push and pull request.

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` builds with `VITE_BASE=/<repo>/` and publishes `dist/` via GitHub
Pages. One-time setup: repository **Settings → Pages → Source: GitHub Actions**. The hash router
needs no server rewrites. To build for a sub-path locally: `VITE_BASE=/my-repo/ npm run build`.

## Project layout

```
src/
  types/index.ts            View Models (the frontend-owned contract)
  services/dataService.ts   IDataService + registry (the only data entry point for UI)
  services/mockAdapter.ts   Deterministic mock implementation
  services/mock/            Topology, tiers (5-level hierarchy), energy model, narratives, baseline, CSV, stegTariff
  services/futureApiAdapter.ts  FastAPI placeholder
  store/useDemoStore.ts     Versioned persisted Zustand store (schema v3)
  i18n/                     translations.ts (EN + FR), ar.ts + ar.part*.ts (Arabic draft), useT.ts
  lib/                      router, format, incidents (single "active" definition), provenance
  index.css                 Design tokens + tone utilities (Tailwind v4)
  components/               UI kit, shell, charts
  features/                 client / supervisor (3D map) / admin / simulation pages
  __tests__/                Vitest tests
e2e/                        Playwright specs
```

See `PROJECT_STATUS.md` (state and contracts), `docs/REPO_MAP.md` (file inventory),
`UI_SNAPSHOT.md` (screen blueprint), `VERIFICATION.md` (how the app is verified) and
`docs/SITE_AUDIT_AND_CRITIQUE.md` (dated audit; a historical snapshot).
