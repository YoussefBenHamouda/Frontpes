# STEG EnergyMind / Sypen — Project Status

_Last verified against the code: 2026-12-06 (branch `phase-3-ci-docs`)._

## Standing rule: UI snapshot
Whenever any UI layout, spacing, component, or page structure is modified, update the affected section of `UI_SNAPSHOT.md` in the same turn.
`UI_SNAPSHOT.md` (project root) is the plain-text visual blueprint of every screen for external UI/UX review.

## Where things stand
A working frontend-only demo with three roles (Client, Shift Supervisor, System Administrator), EN / FR / AR (RTL) and Light / Dark themes. All data is mock, behind `IDataService`; there is no backend and no real auth.

| Area | State |
|---|---|
| Client portal | Home, Consumption (timeline + heatmap), Green Advisor (custom panels, wattage, orientation, 0–30 kWh battery, live `IsoHouse`), Assistance (live two-way loop), Energy Report |
| Supervisor | Three.js five-level Grid Map (Tunisia → dispatch zone → governorate → delegation → street view) with a list view, Capacity & green-energy curve, Incidents queue + detail + decisions |
| Admin | AI Pipeline, Platform Monitoring, Audit Logs, Test & Simulation (CSV import, fault scenarios; Admin only) |
| Data volume | 24 governorates, 122 delegations, 412 sectors, 7,257 buildings (tiers); 560 monitored houses; baseline of 26 incidents (17 active), 3 requests, 28 audit entries |
| Languages | EN, FR, AR (990 keys each). Arabic is a draft that needs native review (`src/i18n/ar.ts`, glossary `src/i18n/GLOSSARY_AR.md`) |
| Quality gates | `verify-geo`, `typecheck`, Vitest (`src/__tests__/`), Playwright smoke (`e2e/`), GitHub Actions CI, GitHub Pages deploy workflow |

## Architecture
- **Adapter pattern.** UI → `useDataQuery` / `useMutation` → `getDataService()` → the active `IDataService`. Components never import an adapter; `main.tsx` is the only place that chooses one. `IDataService.kind` is `'mock' | 'api'`.
- **Mock "backend".** `mockAdapter.ts` reads the static topology, tiers and deterministic energy model (`services/mock/*`) and reads/writes mutable demo data through `useDemoStore.commitData`. Mutations notify `subscribe()` listeners, so every open view (and other tabs, via the `storage` event) refreshes.
- **Incidents are the single source of truth.** Persisted incidents in `useDemoStore.data` drive everything. `src/lib/incidents.ts` defines "active" once (awaiting decision, approved, dispatched; not resolved or rejected) and the node state an incident imposes. House states, tier statuses, map HUD and hover-card counts, the list view and the Incidents queue all derive from it (`services/mock/tiers.ts` applies an overlay of the persisted incidents; it generates no faults of its own). A fresh store shows 17 active incidents everywhere.
- **Honest provenance.** `src/lib/provenance.ts` renders "Measured" only when `kind === 'api'`; with the mock adapter it shows "Simulated". "Estimated" is used for projections (Advisor), "AI-generated" for AI output.
- **Demo authentication.** `session` holds a demo user ID only: no passwords, no tokens.
- **Routing.** Hash router (`#/section/param`) with deep links (`#/incidents/INC-2041`, `#/grid/house_08`, `#/pipeline/INC-2038`). A malformed hash (e.g. `#/%E0%A4%A`) is treated as an empty route and falls back to the role's default section. Roles are enforced by `isSectionAllowed` (Client → `#/home`, Supervisor → `#/grid`, Admin → `#/pipeline` when a section is not allowed).
- **Error handling.** `ErrorBoundary` wraps the root and the routed page (keyed by route); lazy-chunk failures offer Reload.

## Key contracts
- **Persistence:** name `steg-energymind-demo`, `STORE_SCHEMA_VERSION = 3`, slice `{ preferences, session, data }`. `index.html` reads `state.preferences` before first paint (theme, `lang`, `dir`). `migrate`/`merge` validate the payload and fall back to the baseline, keeping theme and language. Write failures fall back to memory and show a banner. Bump the version when the persisted shape changes.
- **Reset Demo Data:** restores the deterministic baseline (clears requests, decisions, imported CSVs, scenarios; adds an audit entry). Preferences and session are kept.
- **i18n:** every UI string is a key in `translations.ts` (`fr: Record<TranslationKey, string>`) plus the Arabic table in `ar.ts`; `src/__tests__/i18n.test.ts` checks key parity and placeholders. Backend-style narrative text travels as `LocalizedText { en, fr, ar }`. Text the user typed is never translated.
- **RTL:** Arabic sets `lang="ar" dir="rtl"` on `<html>` (App effect and the pre-paint script). Use logical utilities (`ms-/me-/ps-/pe-/start-/end-/text-start`); directional icons carry `rtl:-scale-x-100`. Recharts containers and the Grid Map canvas/labels stay `dir="ltr"`. Numbers use Western digits (`ar-TN-u-nu-latn`).
- **Design tokens:** `src/index.css` (default Tailwind palette disabled). Tones via `data-tone` + `tone-*`. State is never colour alone: icon + label; simulated data also gets a dashed border.
- **Data honesty:** only whole-house meter values and feeder/post aggregates; missing data is `null` and renders as an empty state; capacity history older than 90 days is *Simulated* and shaded.
- **Grid vocabulary:** Poste Source HTB/HTA, Poste MT/BT, HTA 30 kV / 15 kV, BT 400/230 V in display strings.
- **STEG constants:** `src/services/mock/stegTariff.ts` holds only values read from official STEG pages (BT residential bands effective 2022-05-01, surtaxes, VAT, PROSOL Économique eligibility and fees), each with `source` and `asOf`. `STEG_OPEN_ITEMS` lists what is unverified (band application rule, PROSOL subsidy/loan terms, kit price, injection/netting). Savings, injection and PROSOL payback are **not implemented** until official figures are supplied.

## Known limitations
- Pipeline timings, service health, history before 90 days and all AI output are simulated by design and labelled so.
- Charts use average values per bucket; peak loads within an hour are not modelled.
- Imported CSV readings are shown (house drawer, datasets list) but not merged into the consumption charts.
- No PDF export of the energy report, by specification.
- Delegation, sector and street geometry is illustrative, not real parcels; tier-only delegations and sectors are not searchable.
- With very large Advisor systems the evening coverage can read 100 %, because long cloudy periods are not modelled (the assumptions list says so).
- Arabic plural forms of "{count} + noun" are not grammatically handled; native review needed.
- Interactive SVG hotspots on the Advisor house drawing are under 44 px on phones.
- Some copy still says "measured" in plain wording (e.g. capacity notes) even though badges say Simulated under the mock adapter.

## Phase tracker
| Phase | Scope | Status |
|---|---|---|
| v1 | Vite/TS/Tailwind, tokens, View Models, i18n, adapters, mock backend, all role pages | Done |
| v3 | Visual redesign (open canvas, login, shell) | Done |
| v4 | Three.js Tunisia map (five-level ladder, flights, street diorama, national overview HUD), customizable Green Advisor, full 24-governorate demo data | Done |
| 1 | Hardening: router crash fix, error boundaries, single incident source, honest badges, Admin-only simulation, hygiene, Vitest | Done |
| 2 | Arabic + RTL, grid vocabulary, mobile polish (HUD summary chip, 44 px targets), STEG constants file | Done; economics (tariff savings, PROSOL) skipped pending official figures |
| 3 | Playwright smoke tests, GitHub Actions CI, GitHub Pages deploy, docs refresh | Done on this branch |

## History (condensed)
The app began as a v1 with an SVG node-graph grid; v3 redesigned the UI; v4 replaced the grid with a MapLibre map and then with the isolated Three.js map (MapLibre and OpenFreeMap were removed; `GraphCanvas.tsx` and the tile cartogram no longer exist). The per-step logs for those changes live in git history. `docs/SITE_AUDIT_AND_CRITIQUE.md` is a dated audit written before Phases 1–3; where it disagrees with this file, this file wins.

## Next
- Native review of the Arabic strings; plural handling.
- Tariff savings, injection rules and PROSOL payback once official STEG/ANME figures are supplied.
- Real delegation polygons; split `gridScene.ts`.
