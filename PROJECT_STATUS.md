# STEG EnergyMind / Sypen — Project Status

_Last updated: all phases (1A → 5) complete._

## Phase tracker

| Phase | Scope | Status |
|---|---|---|
| 1A | Vite/TS/Tailwind config, design tokens + 6-state utilities, View Models | ✅ |
| 1B | `i18n/translations.ts`, `services/dataService.ts`, `services/futureApiAdapter.ts` | ✅ |
| 1C | `services/mockAdapter.ts` + `services/mock/*`, `store/useDemoStore.ts` | ✅ |
| 2 | `useDataQuery`, Login, App Shell (role switcher, EN/FR, light/dark, reset), `App.tsx`, `main.tsx` | ✅ |
| 3A | Client Home, Detailed Consumption, Green Energy Advisor | ✅ |
| 3B | Technical Assistance (live two-way loop), My Energy Report | ✅ |
| 4A | Custom SVG 6-state grid map (zoom/pan, breadcrumbs, search, legend, stats, drawer, mobile list) | ✅ |
| 4B | Capacity & Green Energy curve, Incidents queue, Incident detail + Decision bar | ✅ |
| 5 | Agent Pipeline, Platform Monitoring, Audit Logs, shared Test/Simulation (CSV + scenarios), QA | ✅ |

## Architecture

- **Adapter pattern.** UI → `useDataQuery` / `useMutation` → `getDataService()` → the active `IDataService`. Components never import an adapter. `main.tsx` is the only place that chooses one.
- **Mock "backend".** `mockAdapter.ts` reads the static topology and the deterministic energy model (`services/mock/*`) and reads/writes mutable demo data through `useDemoStore.commitData`. Mutations notify `subscribe()` listeners, so every open view refreshes immediately, including other tabs (via the `storage` event).
- **Node statuses are derived from persisted incidents.** awaiting → AI anomaly (or Power off for a measured outage), approved → Confirmed fault (or Power off), dispatched → Under investigation, resolved/rejected → back to Normal or Prosumer. Keeping one source of truth means the graph and the queue can't drift apart.
- **Demo authentication.** `session` holds a demo user ID only: no passwords and no tokens. A production auth provider would replace `signIn`/`signOut` and supply the `actor` that adapters receive.
- **Routing.** A small hash router (`#/section/param`) with deep links: `#/incidents/INC-2041`, `#/grid/house_08`, `#/pipeline/INC-2038`.

## Key contracts

- **Persistence:** name `steg-energymind-demo`, version `1`, slice `{ preferences, session, data }`. `index.html` reads `state.preferences` before the first paint. `migrate` and `merge` validate the payload and fall back to the baseline, keeping theme and language. Write failures (quota exceeded, private mode) fall back to memory and show a banner.
- **Reset Demo Data:** restores the deterministic baseline, which clears requests, decisions, imported CSV files and scenarios, and adds an audit entry. Preferences and session are kept.
- **i18n:** every UI string is a key in `translations.ts` (`fr: Record<TranslationKey, string>`, so a missing French key fails the type-check). Narrative text that a backend would produce (AI explanations, similar cases, scenario names) travels as `LocalizedText { en, fr }`. Text the user typed is never translated.
- **Design tokens:** see `src/index.css`. The default Tailwind palette is disabled. Tones are applied with `data-tone` plus the `tone-*` utilities. Every state and data-source badge pairs colour with an icon and a label, and simulated data also gets a dashed border.
- **Data honesty:** only whole-house meter values and feeder aggregates are shown. Missing data is `null` and renders as an empty state. Capacity history older than 90 days is marked *Simulated* and shaded. Advisor and score outputs are marked *Estimated*. AI output is marked *AI-generated* and kept visually separate from human decisions, which are marked *Verified by a person*.

## Changes to Phase 1A files (minimal diffs)

- `types/index.ts`:
  - `HouseTelemetry.exportedLast24hKwh`
  - `ANOMALY_TYPES` gained `safety_hazard` and `reported_issue`, so client reports never reuse meter-based narratives
  - a `resolve` decision (`ResolveDecision`, `DECISION_KINDS`, input union), so dispatched work can be closed
  - `IncidentLocation` and `Incident.location`
  - `Incident.affectedHouseIds`, because scenarios affect several houses
  - `AUDIT_ACTIONS` gained `incident_resolved`
  - `CSV_MAX_DATA_ROWS` and the `too_many_rows` issue code
- `index.css`:
  - `graph-in` animation
  - `tone-arc` utility
  - `svg-text-halo` utility

## Known limitations

- Not verified against the npm registry: the package versions are the pins in `package.json` (`npm install` creates the lockfile). See `VERIFICATION.md` for how the code was checked.
- The pipeline timings, service health, the history before 90 days and all AI output are simulated by design and labelled as such.
- Charts use average values per bucket; peak loads within an hour are not modelled.
- Imported CSV readings are stored and shown (house drawer, datasets list) but are not merged into the consumption charts, so measured and test data stay separate.
- There is no PDF export of the energy report, as specified.
