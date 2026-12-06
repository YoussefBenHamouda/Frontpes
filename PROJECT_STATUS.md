# STEG EnergyMind / Sypen — Project Status

_Last updated: v1 phases (1A → 5) complete · UI/UX redesign R1 → R9 complete (Client redesign, Supervisor/Admin harmonization, final verification)._

## Standing rule: UI snapshot
Whenever any UI layout, spacing, component, or page structure is modified, update the affected section of `UI_SNAPSHOT.md` in the same turn.
`UI_SNAPSHOT.md` (project root) is the plain-text visual blueprint of every screen for external UI/UX review.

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

## UI/UX redesign track

Scope rule: the **Client** portal gets a full redesign; **Supervisor** and **Administrator** get visual harmonization only (no structure, navigation, feature or data changes).

| Phase | Scope | Status |
|---|---|---|
| R1 | Design foundation: tokens, light/dark consistency, typography, motion, shared UI | ✅ |
| R2 | Login and demo-profile identity | ✅ |
| R3 | Client shell (top nav) and Home, 3D house foundation | ✅ |
| R4 | Client Consumption (timeline + calendar heatmap) | ✅ |
| R5 | Green Advisor (flagship house experience) | ✅ |
| R6 | Client Assistance timeline and editorial Energy Report | ✅ |
| R7 | Supervisor visual harmonization | ✅ |
| R8 | Administrator visual harmonization | ✅ |
| R9 | Final consistency and regression review | ✅ |

### R1 — Design foundation (done)

**Files modified:** `src/index.css`, `src/components/ui/Button.tsx`, `src/components/ui/Card.tsx`, `src/components/ui/Form.tsx`. `tones.ts` was reviewed and kept unchanged: its tone and icon mappings already pair every state with an icon and label.

**Tokens added (light + dark, exposed as Tailwind colours):**
- Surfaces: `surface-hover`, `surface-glass` (translucent HUD), `line-subtle` (hairline), `--edge-highlight` (1px inner top edge, only visible in dark mode).
- Brand/interaction: `primary-press`, `--focus-halo`, `success-fg` (text on success fills; replaces `text-surface`).
- Charts: `chart-previous` (previous-period comparison), `--chart-selection` (range selection), ready for R4.
- Typography: `text-display`, `text-eyebrow`; headings get tighter tracking and balanced wrapping.
- Motion: `ease-fluid` = `cubic-bezier(0.22, 1, 0.36, 1)` is now Tailwind's default transition curve (180ms), and every keyframe animation (fade, rise, drawers, graph-in) uses it. `prefers-reduced-motion` handling is unchanged.

**Utilities added:** `surface-glass`, `hairline`, `lift` (hover lift, motion-safe), `numeric` (tabular figures), `focus-field` (primary border + soft halo for text controls).

**Refinements:**
- Elevation is quieter: hairline borders carry hierarchy, shadows only separate.
- `tone-badge`: smaller radius (7px, less "pill"), border is the tone stroke mixed to 45% so badges stay low-key, tabular numerals. The prosumer badge keeps its full forest border and mint fill (brand rule). Simulated keeps its dashed border. All `--st-*` values, `data-tone` and `tone-*` utilities are preserved.
- Dark-mode consistency: themed scrollbars, native `<option>` lists, checkbox/radio accent colour.
- Base: `table`, `time`, `output`, `data` use tabular numerals.
- Button: medium weight, press scale (disabled under reduced motion), hover/press tokens, `success` uses `success-fg`. IconButton: thinner 18px icons.
- Card: header icon is a plain muted glyph (no tinted box-in-box), hairline header divider. KPI tile: `numeric` value, quieter label/unit. PageHeader: refined scale and tracking.
- Form: text controls use `focus-field`, Segmented control is a tighter neutral track with a raised selected segment.

**Verification:** `npm run typecheck` 0 errors; `npm run build` passes (the existing >500 kB `charts` chunk warning is unchanged). Checked visually on Client Home (light + dark) and the Supervisor grid map (dark).

**Known issues carried to later phases (from R1, both resolved in R3/R5):**
- `GreenAdvisorPage.tsx` uses `bg-brand-mint` as a progress-bar fill and the Home page shows a mint icon tile; both break the "mint only for prosumer badge fill" rule and will be removed in R3/R5 when those pages are redesigned.
- Client Home still has the redundant Green Advisor / Energy Report shortcut cards; R3 removes them.

### R2 — Login experience (done)

**Files:** `src/components/shell/LoginScreen.tsx` (rewritten), `src/components/shell/LoginStage.tsx` (new), `src/index.css` (role + stage tokens, section 7 "Login experience"), `src/i18n/translations.ts` (8 new EN/FR keys: `login.shortcut`, `login.realAuth.*`, `login.layer.*`, `login.stageCaption`).

**Layout:** asymmetric split. Left: a crisp authentication panel (brand, display headline, demo profiles, a separate "STEG account sign-in" block). Right: a sticky full-height visual stage. On mobile the stage becomes a 19rem banner above the panel (no horizontal overflow at 375px).

**Visual centrepiece (`LoginStage`):** pure SVG + CSS, no new dependencies. An isometric exploded stack of three plates, one per role: Home (house with a rooftop solar array), Grid (substation hub and feeder network with flowing energy lines), Platform (data blocks with one active block). Energy beams connect the layers.
- Pointer parallax: `pointermove` writes `--px`/`--py` on the stage through `requestAnimationFrame` (no React re-render), and each layer moves by its own depth. The dot grid and a soft spotlight follow the pointer.
- Calm autonomous motion: layers float out of phase, two blurred ambient orbs drift, and energy dashes flow.
- Hovering or focusing a role card lights up that role's layer in its accent colour and dims the other layers.
- Reduced motion: parallax is not attached, and the global rule stops the CSS animations.
- The stage is decorative (`aria-hidden`). Its labels are translated.

**Demo profiles (tactile cards):** each card has a lit "orb" avatar with the initials and a role glyph (House, Network or Cpu), the role name in the role's accent, a hover lift with an accent-tinted shadow, a press state, an arrow that fills on hover, and a keyboard shortcut (keys 1–3, shown as a `kbd` hint on desktop and ignored while typing). The section carries the existing *Demo data* (simulated) badge.

**Real authentication vs demo:** the "STEG account sign-in" block is informational only (no inputs, no dead button) and is labelled *Not connected in this demo*. `signIn(userId)` and the store session contract are unchanged.

**New tokens:** `--role-client` / `--role-supervisor` / `--role-admin` (exposed as `role-*` colours, reusable for profile avatars in later phases) and `--stage-*` for the stage, tuned separately for light and dark. The mint prosumer colour is not used on the login screen.

**Verification:** `npm run typecheck` reports 0 errors and `npm run build` passes. Checked visually at 1440×900 in light and dark (including the hover highlight) and at 390px mobile, with no horizontal overflow. Sign-in through the cards still opens each portal.

**Known issues (resolved):** the 60px login overflow at 1440×900 was fixed in the polish pass; the `RoleSwitcher` avatars use the role accents since R3.

### R3 — Client shell and Home (done)

- **Shell:** client-only notifications bell (`NotificationsMenu.tsx`) listing requests STEG has updated, unread count kept for the session only; opens the request in Assistance. Role-coloured avatars in `RoleSwitcher`. The reset button is hidden for the Client role (still in the profile menu). Router params are now passed to pages (`onNavigate(section, param)`, `ConsumptionPage.viewParam`, `AssistancePage.requestParam`).
- **Home:** context header (greeting, date, place, meter status, regional badge, open-request shortcut), hero card pairing the isometric house (`house/IsoHouse.tsx`, compact variant, ghost 5 kWp panels) with the main consumption chart (Today / 7 / 30 days), an "At a glance" KPI strip and the three latest requests. Promo shortcut cards removed; mint tile removed.

### R4 — Consumption (done)

- `consumption/TimelineChart.tsx`: area timeline with peak and unusual-variation markers (±1.5σ over complete buckets only), drag-to-zoom, Brush range, accessible data table, provenance in the tooltip.
- Previous-period overlay is offered for the weekly view only (derived from the monthly series); daily/monthly explain why it is unavailable.
- `consumption/CalendarHeatmap.tsx`: Monday-first 30-day calendar with a detail panel, plus today's 24-hour strip. Only data the meter feed provides; incomplete buckets (today) are never flagged as unusual.
- `consumption/analysis.ts`: stats, variation, sums, `isIncomplete` / `completePoints`.

### R5 — Green Advisor (done)

- Cutaway isometric house (SVG + CSS only) with keyboard-accessible hotspots (roof, inverter, battery, house, grid), Midday / Evening scenes and animated energy flows whose widths follow the estimate. Flows carry a **Simulated** badge and a pause control; reduced motion stops them.
- Three-step guided setup (3/5/8 kWp → battery 5–15 kWh → results), then a free configuration panel. Results are all **Estimated**: production, where it goes (direct / battery / grid), demand, self-consumption, battery contribution (difference between battery-on and battery-off estimates, no schema change), export, coverage, CO₂. No costs or tariffs.

### R6 — Assistance and Energy Report (done)

- **Assistance:** request history (master) beside either the new-request form (category tiles, urgency, description, safety advice) or the selected request (`#/assistance/REQ-…`). The chronological timeline only shows what happened: submission (createdAt), the real current status (updatedAt) with the STEG note, and an undated "next step" placeholder. Nothing is auto-completed. A sent confirmation appears after submitting.
- **Energy Report:** editorial layout with a hero summary sentence, sticky section navigation with scroll-spy (Overview, Consumption evolution, Understanding patterns, Energy tips, Next month), six-month trend with the report month highlighted, busiest day, evening-window share, neighbour comparison (**Estimated**), tips with an illustration, "why it matters" and "try this", and a suggested objective (5% below this month, labelled as a personal suggestion). The efficiency score card and its translation keys were removed. No PDF export.

### R7 / R8 — Supervisor and Administrator harmonization (done)

Class-level changes only; no layout, navigation, workflow or data changes:
- Numbers use the shared `numeric` utility (tabular figures) instead of raw `tabular-nums`.
- Internal row dividers use the lighter `line-subtle` hairline; card borders unchanged.
- Map zoom controls and the node hover card use the shared translucent `surface-glass` HUD surface.
- Everything else (cards, headers, badges, buttons, forms, light/dark surfaces) inherits from the R1 shared components and tokens.

Files: `supervisor/IncidentsPage.tsx`, `incidentUi.tsx`, `RequestReplyPanel.tsx`, `grid/GraphCanvas.tsx`, `grid/GridPanels.tsx`, `grid/HouseDrawer.tsx`, `grid/NodeHoverCard.tsx`, `admin/AuditPage.tsx`, `admin/MonitoringPage.tsx`, `admin/PipelinePage.tsx`, `simulation/CsvImportCard.tsx`, `simulation/ScenarioCard.tsx`.

### R9 — Final verification (done)

- `npm run typecheck`: 0 errors. `npm run build`: passes (existing warning: the Recharts chunk is over 500 kB).
- No hex or rgb colours in any `.tsx` file; all new colours live in `src/index.css`.
- EN and FR dictionaries have the same 565 keys. FR nav label for the report shortened to "Mon bilan" so the top nav fits at 1440px.
- Light and dark checked on Client (Home, Consumption, Advisor, Assistance, Report), Supervisor (Grid map, Incidents, Incident detail) and Admin (Audit logs).
- Client ↔ Supervisor loop checked end to end in the browser: client submits REQ-1008 → INC-2043 appears in the Supervisor queue → Supervisor dispatches with a note → the client timeline, status badge and notification bell update → both actions appear in the Admin audit log.

**Known issues:** none open (the four issues found in R9 were resolved in the polish pass below).

### Polish and optimization pass (done)

1. **Home totals unified.** The chart header and the KPI tiles (Today, Last 7 days, Last 30 days) now read the same consumption series (`getConsumptionSeries`, shared query cache keys) and use the same 1-decimal formatter, so the numbers always match. Previously the tile used `getClientKpis` (computed at a different moment, refreshed every minute) and the header summed 2-decimal hourly buckets. The KPI endpoint is still used for the "vs previous period" percentages.
2. **Login fits 1440×900.** New `short` variant in `src/index.css` (desktop width and height ≤ 900px) tightens panel padding, headline size, section spacing and role-card padding. Measured page height at 1440×900: 966px before, 900px after (no scroll) in EN and FR. Taller and mobile layouts are unchanged.
3. **No chunk over 500 kB.** `vite.config.ts` uses a `manualChunks` function that splits React, Recharts, the d3 layer, chart utilities, lucide icons and Zustand into separate cacheable chunks, and `App.tsx` lazy-loads every page with `React.lazy` + `Suspense` so each portal downloads only its own code. Largest chunks now: charts 290.4 kB, index 196.6 kB, react 143.1 kB, charts-d3 75.4 kB, charts-utils 64.5 kB, icons 40.7 kB; every page chunk is under 26 kB. No Vite size warning.
4. **Client house ID.** `house_03` (Riad El Andalous, Ariana) is the canonical demo Client house: it is defined once as `CLIENT_HOUSE_ID` in `src/services/mock/topology.ts` and used by the Client account, the seed incidents and requests. The UI shows the ID from the user record, so no label needed changing. The project brief's `house_01` does not apply to this baseline; the Client ↔ Supervisor ↔ Admin loop runs on `house_03`.

Verification: `npm run typecheck` 0 errors, `npm run build` passes with no warnings.

## v3 Jury Polish (visual redesign only)

Approved plan: Phase 1 Global + Login, Phase 2 Client portal, Phase 3 Supervisor Grid Map as a 24-governorate tile cartogram (Option A: only Ariana, Tunis and Sousse lit and drillable; the other 21 dim, "Not monitored in this demo", no numbers), Phase 4 remaining Supervisor/Admin cohesion and verification. No new workflows, data or dependencies.

### Phase 1 — Global system and Login (done, approved)

- **House labels.** `displayPlace()` / `place()` in `src/i18n/useT.ts` shows `house_03` as "House 3" / "Maison 3" across Client home, incidents, incident detail, grid map, hover card, drawer and search. Narratives (`services/mock/narratives.ts`) fill `{place}` with the readable label. Search accepts "House 8" / "Maison 8". Internal IDs and routes are unchanged. `STORE_SCHEMA_VERSION` is now 2 so saved demo data with old narrative text is rebuilt once (theme and language kept).
- **Ambient backdrop.** `.app-ambient` on the AppShell root with new `--ambient-a/b/c` tokens (light and dark).
- **Portrait avatars.** New `src/components/shell/RoleAvatar.tsx` (decorative SVG, token-painted via `.avatar-*` classes and new `--avatar-*` tokens) replaces initials on the login cards and in the role switcher.
- **Login as one scene.** The panel border and solid fill are gone; the shell carries the stage gradient, a long reading veil and a slow aurora drift; the stage is transparent and its pointer light spans the scene. Role cards are frosted. One-click demo entry, keys 1–3 and the info-only STEG account block are unchanged.
- **Checks.** 1440×900: page height 900px (no scroll) in EN and FR, light and dark. FR top nav at 1280px: no overflow for any role, so no nav change was needed. `npm run typecheck` 0 errors; `npm run build` passes, no size warning (largest chunk: charts 290.4 kB).

### Phase 2 — Client portal (done, approved)

- **Home** (`ClientHome.tsx`): one integrated hero replaces the separate header and house/chart card. Left: greeting, name, location, meter, and a compact house with a single grid → home flow (new compact cable route in `IsoHouse.tsx`; no ghost panels, since `house_03` is not a prosumer) and a "STEG grid → home" chip; the solar prompt is its own button. Right: regional status, attention, today's total at 2.5rem and the chart.
- **Consumption:** weekly and monthly views draw one zero-based bar per day; today's running total is a faint dashed bar ("so far" in the tooltip). Axis ticks get 2 decimals when totals are below 1 kWh (no more repeated "0" ticks). Calendar colours span complete days only, so today's partial total no longer flattens the scale; each cell has a bar on one absolute scale and shows 1 fixed decimal; today is a dashed "so far" cell. The day panel adds "This day vs 30-day average" bars.
- **Green Advisor:** "Your home today" (Measured: no panels, grid → home only, measured 30-day total) vs "With solar" (Estimated: the existing simulator). Picking a size switches to the solar view.
- **Assistance:** category tiles are compact rows with an icon chip. **Report:** the six-month trend is a bar chart with the report month solid; tip notes use left rules instead of filled boxes (`.tip-action` removed).
- New keys (EN/FR): `home.flowGrid`, `home.flowGridBody`, `heatmap.soFar`, `heatmap.thisDay`, `heatmap.average30`, `advisor.mode.*`, `advisor.today.*`; `home.houseAlt` reworded.
- Checks: EN light and FR dark screenshots of all five Client pages, no console errors, no horizontal overflow. `npm run typecheck` 0 errors; `npm run build` passes.

### Phase 3 — Supervisor Grid Map and Capacity (done, approved)

- **National level is now a tile cartogram** (`src/features/supervisor/grid/GovernorateCartogram.tsx`, Option A): Tunisia's 24 governorates as equal tiles on a 5 × 9 grid placed by geography, north on top. Ariana, Tunis and Sousse (the only regions in the data) are raised, tinted by their state, show their state and a state-mix bar, and drill down on click or Enter. The other 21 are flat and dim with "Not monitored", no numbers, and are not focusable. On phones the map is an overview with three large buttons for the monitored governorates. Region and neighbourhood levels still use the radial `GraphCanvas`; houses still open `HouseDrawer`.
- **Legend:** state hints wrap instead of truncating.
- **Capacity (hierarchy only):** scope and range moved to a plain toolbar; KPIs are one divided strip with peak load as the lead figure; the % axis uses 25% steps and the kW axis the same tick count; series toggles are light pills.
- New keys (EN/FR): `gov.*` (24), `grid.notMonitored`, `grid.notMonitoredAria`, `grid.cartogramNote`, `grid.cartogramAria`, `grid.helpCartogram`.
- Checks: EN light and FR dark at 1440px, 390px mobile (no horizontal overflow), drill Tunisia → Tunis → neighbourhood → house drawer, no console errors. `npm run typecheck` 0 errors; `npm run build` passes.

### Phase 4 — Supervisor/Admin cohesion and final verification (done, awaiting review)

- **Incidents:** the four count cards are now one divided strip, matching Home and Capacity.
- **Incident detail:** the AI recommendation is a left rule instead of a filled box; similar past cases are hairline-divided columns instead of boxes inside the card.
- **Monitoring:** service cards drop the heavy coloured left border; the health badge carries the state.
- Pipeline, Audit Logs and Test & Simulation already matched and were left as they are.
- End-to-end loop verified in the browser: Client (House 3) submits REQ → Supervisor queue count and row appear → Dispatch inspection with a note → Client timeline shows "Technician dispatched" and the bell shows 2 new → Admin Audit Log lists both entries with the note → Reset Demo Data restores the baseline.
- Audits: no hex or rgb colours in any `.tsx`; EN/FR key parity is enforced by the `Record<TranslationKey, string>` type on `fr`. `npm run typecheck` 0 errors; `npm run build` passes.

## v4 — 3D Grid Map and customizable Green Advisor

### Step 1 — 3D semantic-zoom Grid Map (done, approved)

- **Engine:** `maplibre-gl` 5 (own lazy chunk, loaded only on the Grid Map page). Basemap: OpenFreeMap Positron (light) / Dark, no API key; offline fallback to our own outlines.
- **Geography:** `src/data/tunisiaGovernorates.geojson` from geoBoundaries gbOpen TUN ADM1 (simplified, OpenStreetMap, ODbL), trimmed to 92 KB with ISO codes and label points. The link first suggested (riatelab) was unusable (duplicated and missing governorates, no licence).
- **New files:** `src/features/supervisor/map/TunisiaGridMap.tsx` (map, HUD, labels, semantic zoom), `mapGeo.ts` (governorates, approximate neighbourhood hubs, illustrative substations and home lots, GeoJSON builders), `mapTheme.ts` (CSS-token bridge, basemap loader).
- **Removed:** `GovernorateCartogram.tsx`, `GraphCanvas.tsx` and their CSS and unused keys. Kept: NodeHoverCard, GridSearch, HouseDrawer, list view, legend.
- **Tokens:** new `--map-*` (light and dark) in `src/index.css`. No colours in TSX.
- **Keys (EN/FR):** `map.*`, `grid.helpList`.
- Checks: national → governorate → street by click and by wheel, zoom back out by wheel (breadcrumb follows), house opens the drawer, hover card, EN light, FR dark, 390px phone with no horizontal overflow, no console errors. `npm run typecheck` 0 errors; `npm run build` passes.

### Step 2 — Customizable Green Advisor (done, awaiting review)

- **Types (`src/types/index.ts`):** `SOLAR_CAPACITY_OPTIONS_KWP` replaced by `PANEL_COUNT_RANGE` (0–24), `PANEL_COUNT_PRESETS` (6/12/18), `PANEL_WATTAGES` (400/450/550) + `PANEL_AREA_M2`, `ROOF_ORIENTATIONS` (south, south_east_west, east_west), `BATTERY_SIZE_RANGE_KWH` (0–30, step 1). `SolarAdvisorInput` is now `{ panelCount, panelWattage, orientation, batteryEnabled, batteryKwh }`; `SolarAdvisorEstimate` adds `capacityKwp`, `panelAreaM2`, `eveningCoveragePct`.
- **Model (`mockAdapter.ts`, via `dataService`):** hourly battery state-of-charge simulation (90 % usable, 0.95 one-way efficiency), orientation yield and spread factors (100 / 95 / 85 %), an eight-day weather pattern with a warm-up pass, evening window 18:00–22:00. All figures `provenance: 'estimated'`; no costs, tariffs or payback.
- **IsoHouse:** props `panels`, `panelWattage`, `ghostPanels`, `batteryKwh`. Draws exactly N panels (rows of 6, length by wattage, only new panels animate) and a battery stack of 5 kWh modules with the last one part-filled. ClientHome is unchanged (flows only).
- **Advisor screen:** `ArrayControls` (stepper slider, preset chips, kWp and m² summary, wattage and orientation segmented controls) and `BatteryControls` (Switch + stepper slider), used in the guide and in Explore mode. Results add "Your system" and "Evening use covered". Assumptions add orientation, battery and weather notes.
- **Keys (EN/FR):** `unit.kwp`, `advisor.panels*`, `presetsLabel`, `arraySummary`, `wattage*`, `orientation*`, `battery(Decrease|Increase)`, `result.system*`, `result.evening*`, `assumption(Orientation|Battery|Weather)`; removed `advisor.capacity`, `capacityHint`, `panelsAndRoof`.
- **Known limit:** with large systems (e.g. 18 × 550 W + 22 kWh) the evening coverage can read 100 %, because long cloudy periods are not modelled. The weather assumption says so instead of capping the number.
- Checks: EN light desktop, FR dark 390px phone (no horizontal overflow), 24 panels + 30 kWh midday and evening scenes, 0 panels, ClientHome house still renders, no console errors. `npm run typecheck` 0 errors; `npm run build` passes.

### Upgrade Stage 1 — Config rules and full demo data (done, awaiting review)

- **Rules:** `CLAUDE.md` now describes the isolated Three.js map target and the rule that seed data lives only in the mock layer. `.claude/rules/3d-grid-map.md` is rewritten for Three.js (lazy `three`, Tunisia-only simplified geometry, full disposal, `getComputedStyle` colours, full-bleed). `ui-styling-i18n.md` gains the anti-boxiness rule.
- **Topology (`mock/regions.ts`, `mock/topology.ts`):** all 24 governorates with ISO code, energy profile (urban/commercial, industrial/port, solar/prosumer, agricultural/residential), named substation, and 70 real delegations or districts. There are 560 houses (169 prosumer, 94 high-load) on illustrative street blocks. Coordinates were checked point-in-polygon against the governorate outlines (0 misses). `house_01`–`house_64` and the 8 original neighbourhoods are unchanged.
- **Model:** a regional PV yield factor (0.95 north-west to 1.13 Tataouine) feeds hourly flows, monthly flows and `solarEstimate`. The client house factor is 1.0, so its figures are unchanged. Shared hour context and per-day mood are memoised; the country 30-day capacity series takes about 0.35 s.
- **Types (optional, backend-safe):** `NodeGeo`, `StreetBlockRef`, `FeederInfo`, `HouseLoadClass`, `RegionEnergyProfile`, `DatasetInfo`. Snapshot nodes carry `geo` / `block` / `loadClass` / `feeder` / `isoCode` / `energyProfile`, and the snapshot carries `dataset: { origin: 'demo_seed' }`.
- **Baseline:** 26 incidents across 20 governorates at every status, 3 client requests for `house_03` (REQ-1002, 1004, 1007) and 28 audit entries. `STORE_SCHEMA_VERSION` is 3, so the new baseline loads (theme and language are kept).
- **Not changed:** the MapLibre map still only draws Ariana, Tunis and Sousse hubs. Stage 2 wires the rest from `node.geo`. There are no new UI strings, so EN/FR parity is unchanged.

### Upgrade Stage 2 — Isolated 3D sculptural Tunisia map (done, awaiting review)

- **Engine:** `maplibre-gl` and the OpenFreeMap basemap are removed. `three` 0.171 renders a Tunisia-only relief (`map/gridScene.ts`) loaded through a dynamic import into its own `three` chunk (~514 kB, 131 kB gzip; `gridScene` chunk ~96 kB with the geometry).
- **Geometry:** `scripts/simplify-geo.mjs` builds `src/data/tunisiaSimplified.json` (Douglas–Peucker, 5.1k → 3.5k vertices, islets dropped). World space is a local km plane (`mapGeo.ts`).
- **Scene:** 24 extruded governorates (height ∝ √ feeder load) on a plinth with a soft ground shadow; instanced substations, delegation hubs, 560 houses, gabled roofs, 169 angled PV panels, 94 high-load bands, transformers, street strips and incident beacons; flow-shader tubes for national arcs and feeders and flowing service drops. All colours come from `--st-*`/`--map-*` tokens (new: `--map-plinth`, `--map-highload`, `--map-street`, `--map-shadow`).
- **Interaction:** critically damped orbit camera bounded to Tunisia, semantic zoom National → Governorate → Street in both directions with breadcrumb sync on settle, glide flights for breadcrumb/search/deep links, raycast picking, clamped rich hover cards, legend state filter. DPR capped at 2, the loop pauses when the tab is hidden, and everything is disposed on unmount.
- **Layout:** full-bleed canvas (the shell drops its padding on `#/grid`), only glass HUD on top. The List view keeps the old page layout.
- **Keys (EN/FR):** `map.loading`, `map.legendToggle`, `map.filter(Hint|Clear)`, `map.key(Solar|HighLoad|Beacon)`, `map.sourceBadge`, `grid.(loadClass|pvInstalled|feeder|substation|streetBlock|blockSide|streetSide.0|streetSide.1|activeIncident|clickForDetails|capacityUse|profile)`, `loadClass.*`, `profile.*`; updated `map.noteCountry`, `map.help`, `map.helpMobile`; removed `map.offline`, `grid.nodeAriaHouse`.
- Checks: national, governorate (Sfax) and street (Ennasr) levels, house hover and click → HouseDrawer, wheel zoom-out back to national with breadcrumb sync, legend filter, light/dark switch and 375px layout in the dev preview. `npm run typecheck` 0 errors; `npm run build` passes.

### Upgrade Stage 3 — App-wide open-canvas (de-boxed) UI (done, awaiting review)

- **Primitives:** new `band`, `band-strong`, `section-rule`, `metric-strip`, `row-list`, `row-hover` utilities in `index.css`. `Card` gains `variant` (`open` default, `band`, `framed`); the unused `KpiTile` is replaced by `MetricStrip` + `Metric`. `InlineAlert` becomes a 2px leading-rule callout; chart tooltips go glass; Drawer hairlines soften.
- **Pages:** every KPI grid (Home, Consumption, Capacity, Incidents, Advisor) is a hairline metric strip; queues, logs and lists (Incidents, Grid List, Audit, Pipeline, Simulation, Home requests, Advisor concepts) are open row lists; filter bars, rails and the decision panel sit on soft bands. Energy Report, Assistance, Monitoring and Incident detail drop all their boxed panels and nested boxes.
- **Green Advisor:** split workspace — open `IsoHouse` stage (borderless glass legend) beside one band rail holding the guide, then configuration and results. New Measured-vs-Estimated comparison strip (grid use last 30 days [Measured] · grid use with this design per year [Estimated] · coverage [Estimated]) with an honesty note about the differing periods. New keys: `advisor.compare.(title|gridToday|gridWithDesign|note)` in EN and FR.
- **Shell/Login:** header blends into the canvas with a subtle hairline; login role tiles are borderless at rest.
- **Untouched:** `TunisiaGridMap.tsx`, `gridScene.ts` and the `#/grid` full-bleed handling; routes, stores, data flow and all interactions.
- Checks: Supervisor and Client pages in the dev preview at 1280px; Client pages at 375px in dark mode (no horizontal overflow). `npm run typecheck` 0 errors; `npm run build` passes.

### Next steps

- Visual review of Stage 2 on a real 60 Hz display (the preview pane throttles frames).


## v4 follow-up (2026-12-06)
- 3D map: interior label poles, zone clipping, tier-clamped wheel zoom, Back button and backdrop step-out, camera clearance fix, ribbon borders, sideways label packing, district dressing and sub-zone stats (with typed MV/LV `TransformerInfo`).
- Palette: warm stone light / neutral graphite dark tokens in `src/index.css`.
- Data honesty: area roll-ups, area aggregates, regional status and the capacity chart header are now `simulated`. House meter, consumption and client KPI series stay `measured` by contract (a live backend would report them); the demo adapter still generates their values.
- Phones: map HUD compacted at 375px; no horizontal overflow.
- Open: real delegation polygons, quarter/street-block service layer, Arabic/RTL, tests, `gridScene.ts` split. See `docs/SITE_AUDIT_AND_CRITIQUE.md`.


## v4 — Five-level Grid Map ladder (2026-12-06, awaiting review)
- **Data:** `IDataService` gains `getNationalOverview`, `getRegionDetail`, `getGovernorateDetail`, `getDelegationDetail`, `getSectorStreetView` (mock in `mockAdapter.ts` via `src/services/mock/tiers.ts`; typed "not implemented" stubs in `futureApiAdapter.ts`). Deterministic, all `simulated`. Totals: 7 dispatch zones, 122 delegations, 412 sectors, 7,257 buildings across the 24 governorates; four archetypes (urban_dense, coastal_suburban, interior_rural, saharan_oasis) drive building counts and transformer kVA.
- **Map:** new `map/tierGeo.ts` (clipped-Voronoi partition), `map/tierLayer.ts` (L3-L5 layer), micro-inset plateaus on a plinth (ribbons removed), backbone from overview links, tier-strict labels, EN/FR strings (`map.tier.*`, `dispatch.*`, `conn.*`, `building.*`).
- **Checks:** `verify-geo` 24/24, `typecheck` 0 errors, `build` passes. Browser: National (7 labels), Greater Tunis L2 to L3 to L4 to L5 (28 buildings), Tataouine L3 to L5 (Ksar: 9 buildings with an unconnected lot), Light and Dark.
- **Limits:** tier-only delegations/sectors are not searchable; the incident deep link uses the legacy street view; delegation, sector and street geometry is illustrative, not real parcels.

## v4 — Grid Map L1/L2/L5 rework and flight engine (2026-12-06, awaiting review)
- **Deleted:** legacy v1 street view and 3-level distance ladder (`MAP_LEVELS`, `levelForDistance`, `data-node` labels, `onLocate`/`onCloseHouse`/`path` props), unused translation keys and CSS.
- **New:** `map/cameraFlight.ts` (arc/dolly flights, crossfade phases, re-targeting), `map/streetDiorama.ts` (InstancedMesh L5 diorama with dispose). `gridScene.ts` rewritten (L1 zone tints, hover lift, arched backbone with pulses, border ties; L2 postes sources and feeder arcs; exact perspective framing into the HUD-free rect). `IDataService.locateMeterPoint` (mock + not-implemented stub) for the incident deep link.
- **Data:** `loadMw` on zone and governorate summaries (simulated). Seeded delegations hosting monitored homes always have a smart-AMI first sector.
- **Checks:** `verify-geo` 24/24, `typecheck` 0 errors, `build` passes. Browser 1440×900 Light and Dark: L1, L2 Grand Tunis and Sud-Est, L5 El Manar, Hammamet, Remada, Métlaoui deep link, Esc after a header button.
- **Limits:** neighbouring countries are not drawn (project rule): border ties are pins only. Street layouts remain illustrative.
