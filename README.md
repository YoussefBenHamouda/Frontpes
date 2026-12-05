# STEG EnergyMind / Sypen — Smart-grid demo

A frontend-only demo of a smart-grid and household energy-monitoring platform for STEG (Tunisia).
All data comes from deterministic mock data behind an adapter, so a Python/FastAPI backend can
be connected later without touching UI components.

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
npm run typecheck    # strict TypeScript, 0 errors expected
npm run build        # typecheck + production build into dist/
npm run preview      # serve the production build
```

Requires Node.js 20 or newer.

## Demo accounts (one click, no password)

| Account | Role | Portal |
|---|---|---|
| Youssef Trabelsi | Client | Home, consumption, Green Energy Advisor, assistance, energy report |
| Amine Ben Salem | Shift Supervisor | 6-state grid map, capacity curve, incidents and decisions, test & simulation |
| Sarra Mansouri | System Administrator | AI pipeline, platform monitoring, audit logs, test & simulation |

Switch accounts from the avatar menu in the top bar. **Try the live loop:** report a problem as
Youssef, switch to Amine (Incidents → open it → Dispatch or Resolve with a note), then switch back
to Youssef to see the status and the note. Open two tabs to watch the update arrive live.

## Data source

`src/main.tsx` registers the adapter:

- default / `VITE_DATA_SOURCE=mock`: deterministic mock data persisted in `localStorage`
- `VITE_DATA_SOURCE=api` + `VITE_API_BASE_URL=…`: `futureApiAdapter.ts` (a stub that rejects with
  `not_implemented`, rendered as a clean error state)

Copy `.env.example` to `.env.local` to change this.

## Project layout

```
src/
  types/index.ts            View Models (the frontend-owned contract)
  services/dataService.ts   IDataService + registry (the only data entry point for UI)
  services/mockAdapter.ts   Deterministic mock implementation
  services/mock/            Topology, energy model, narratives, baseline, CSV validator
  services/futureApiAdapter.ts  FastAPI placeholder
  store/useDemoStore.ts     Versioned persisted Zustand store
  i18n/translations.ts      Every UI string, EN + FR (FR typed against EN)
  index.css                 Design tokens + 6-state tone utilities (Tailwind v4)
  components/               UI kit, shell, charts
  features/                 client / supervisor / admin / simulation pages
```

See `PROJECT_STATUS.md` for contracts, conventions and known limitations, and `VERIFICATION.md`
for what was tested before delivery.
