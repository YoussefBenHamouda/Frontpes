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
