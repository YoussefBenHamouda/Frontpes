# STEG EnergyMind — Site Audit & Unfiltered Critique

> **Historical snapshot.** Written before Phases 1–3 (router and error-boundary fixes, single incident source, honest badges, Arabic/RTL, tests, CI). Several risks below are now resolved; the current state is in `PROJECT_STATUS.md`, which wins on any disagreement.

_Written 2026-12-06 against branch `v4-grid-map-green-advisor` (base `bf23e95`) plus this session's working-tree changes._

**How to read this.** Everything marked *verified* was read in code or checked by a script in this session. Everything marked *not verified* is inferred from the repo docs or from structure and was not run. Mobile (375 px), contrast ratios and runtime performance were **not measured** in this session, so the critique of them is a risk list, not a finding.

> **Scope note.** The request that produced this report was truncated after the first items of section 2. Sections 3–6 below are my reasonable completion of the brief (data honesty, engineering risk, roadmap, and an honest account of what this session did and did not finish).

---

## 1. Executive snapshot & architecture breakout

### 1.1 What exists

| Role | Routes (hash router) | Notes |
|---|---|---|
| Client | `home`, `consumption`, `advisor`, `assistance`, `report` | Advisor = custom panel count, wattage, orientation, 0–30 kWh battery, live `IsoHouse` SVG |
| Shift Supervisor | `grid`, `capacity`, `incidents` (+ incident detail), `simulation` | `grid` = lazy Three.js map + list view |
| System Administrator | `pipeline`, `monitoring`, `audit`, `simulation` | `simulation` tab is shared with the Supervisor |

Overlays: `HouseDrawer` (supervisor, from map or list), `NodeHoverCard`, `UrgentIncidents` panel, legend panel, notifications menu, preferences, role switcher, `Overlays.tsx` primitives (modal/drawer). Demo "auth" is a role picker for three fixed accounts (verified: no credentials, no real session).

### 1.2 How it fits together (verified)

- **Data flow:** UI → `useDataQuery` / mutations → `getDataService()` → `IDataService` (≈28 methods) → adapter. `main.tsx` is the only place an adapter is chosen (`VITE_DATA_SOURCE=mock|api`).
- **`mockAdapter.ts`** (≈1.4k lines) + `services/mock/*` generate everything deterministically: 24 governorates, 70 delegations/districts, 560 houses (`topology.ts` header). The first 8 neighbourhoods / 64 houses are the "original demo" and incidents, scenarios and the client account are hard-bound to them.
- **`futureApiAdapter.ts`** implements **zero** endpoints; every method rejects `not_implemented`. This is deliberate and honest, but it also means the "clean swap" is untested: nobody has proven that the 28 methods map onto a real API.
- **State:** Zustand `useDemoStore` (persisted, `STORE_SCHEMA_VERSION = 3`) holds session, preferences **and the whole mutable demo dataset**. Reset keeps theme and language.
- **i18n:** custom `useT()`; `fr` is typed `Record<TranslationKey,string>` so a missing FR key fails the typecheck (good guard). `translations.ts` is ≈1.9k lines in one file.
- **Theming:** Tailwind v4, tokens in `@theme` + `:root` / `.dark` in `src/index.css`. The WebGL map reads `--st-*` / `--map-*` at runtime (`mapTheme.ts`) and re-reads on class change. No hex literals in `.tsx`/`.ts` (verified by grep; the only match is a comment).
- **Three.js:** isolated in `gridScene.ts` (≈2k lines) behind a dynamic `import()` with its own chunk; the React shell (`TunisiaGridMap.tsx`) writes label transforms through direct DOM writes, not React state.

### 1.3 Backend readiness matrix

| Feature / service | Ready for real STEG APIs? | What blocks it |
|---|---|---|
| `IDataService` contract | **Partial.** Single, typed seam; UI never imports an adapter | Contract invented from the mock; no OpenAPI, no pagination, no error taxonomy beyond `DataServiceError` |
| Grid snapshot (`getGridSnapshot`) | **No.** Returns the *entire* 24-gov / 70-delegation / 560-house tree in one call | Needs tiled / lazy-by-level loading; the map's `setData` rebuilds every layer on each snapshot |
| Map geometry | **Self-contained** | Governorate outlines are real (geoBoundaries); delegation hubs are *approximate* and house lots *illustrative*, by design |
| Incidents + decisions | **Partial** | State machine lives in the mock adapter; no OMS/SCADA lifecycle (see 2.3) |
| Client KPIs / consumption | **Partial** | Whole-house meter only (good), but series are synthesised from `energyModel.ts` |
| Solar/battery estimate | **No** | Computed client-side-in-adapter with fixed constants; a real service would own irradiance, tariff and degradation |
| Client requests / assistance | **Partial** | Two-way loop works against the store; no auth identity, no attachments |
| Agent pipeline, monitoring, audit | **No** | Pure narrative fixtures (`narratives.ts`, 650 lines of prose templates) |
| CSV import / fault scenarios | **No** | Local validation only; "triggering" a scenario mutates the store |
| Auth / roles | **No** | Role picker; route guarding is `isSectionAllowed` on the client |
| Persistence | **No** | `localStorage` blob; schema bump = data wipe |

---

## 2. Brutally honest critique

### 2.1 UX & workflow friction
- **Three tiers, two navigation systems.** The map has semantic zoom + breadcrumb + list view + search + legend filter + urgent-incidents overlay. A first-time supervisor has to learn all of them; there is no onboarding and the only affordance is a help string hidden below `lg`.
- **Incident → map is a detour.** `UrgentIncidents` and `IncidentsPage` overlap in purpose. The same incident can be reached four ways (queue, detail, map overlay, search), with no single "I am handling this" state shared between them (not verified end-to-end).
- **Simulation tab shared by two roles** means a Supervisor and an Admin see the same CSV/scenario tools, which is wrong for a real permissions model (a shift supervisor should not be able to inject fault scenarios in production).
- **Reset Demo Data is a global destructive action** reachable from the shell; fine for a demo, a trap in a pilot.
- **Click model was erratic before this session.** Wheel zoom jumped across tiers and the camera could end up inside a plateau on deep links (see §6 for the fixes and what is unverified).

### 2.2 Visual & layout flaws
- **Map text density.** Governorate pills, delegation pills with load figures, substation pills and the urgent panel compete at region level. Collision handling was vertical-slot only; this session adds focus-first priority but it is still greedy, not optimal (§6).
- **Plateau heights encode load** (`LOAD_HEIGHT`). It reads beautifully and is semantically dubious: height implies elevation to a lay viewer.
- **Borders are 1 px WebGL lines.** On high-DPI screens they are hairlines; "unmistakable" borders need mesh-based ribbons. Not done this session.
- **Boxiness remains** wherever the rules allow it ("self-contained interactive unit"): drawers, legend, glass HUD panels. The open-canvas redesign happened only in commit `71c3b09`; consistency across all 13+ pages was **not re-audited**.
- **Mobile (375 px) — not verified.** Risks: the map HUD stacks breadcrumb, level steps, search, view switch, legend and controls; the incidents panel defaults to a pill on phones (good), but the HUD row can still wrap into the canvas.
- **Charts:** Recharts via `chartKit`; legibility at small widths and in the new warm-graphite dark theme was not re-checked.

### 2.3 STEG domain realism gaps
- **No OMS/SCADA lifecycle.** Real operations have switching orders, isolation/earthing, crew dispatch states, estimated restoration times, customer-minutes-lost (SAIDI/SAIFI) and planned vs unplanned outages. Here an incident is detected → decided → closed.
- **Network topology is invented.** Substations, delegation hubs and street blocks are generated from a governorate catalogue (`regions.ts`). There is no real STEG network (HTA/BT feeders, poste source, PTC/MT-BT transformer cabinets, cabine types). The map says so ("illustrative"), but the **terminology** (feeder names, voltage levels) is not STEG's.
- **No tariff reality.** STEG's tranche tariff, the net-metering/PROSOL/autoproduction regime and ANME rules are absent from the Advisor, so payback figures cannot be trusted as Tunisian.
- **No prepaid/ smart-meter reality.** "Whole-house meter" telemetry is assumed; Tunisian AMI coverage is partial, and the demo never shows missing/stale meter data.
- **Prosumer export is a toggle**, not an interconnection process (application, inspection, bidirectional meter).
- **Language:** EN/FR only. Arabic (the language of most STEG customers) and RTL are absent entirely.

---

## 3. Data honesty & provenance
- Provenance badges (Measured / Estimated / Simulated / AI-Generated) exist as types on most view models (verified in `types/index.ts`). Whether every UI usage is *truthful* was **not audited line by line**.
- Everything is Simulated in fact. A "Measured" badge on mock data is a lie unless the adapter says `kind: 'mock'` visibly; I did not verify that the UI always surfaces `kind`.
- The map note and source badge disclose the illustrative layout; keep that disclosure on every new scene element.

## 4. Engineering & performance risks
- **No tests, no lint** (verified: no scripts). All safety is `tsc --strict` plus `verify-geo.mjs` (24/24 polygon validity). Refactors of `gridScene.ts` have no regression net.
- **`gridScene.ts` is ≈2k lines in one class** (setData, layers, camera, picking, labels). It works, but it is the highest-risk file in the repo and the hardest to hand to a second developer.
- **`setData` disposes and rebuilds every layer** on any snapshot change; with an API that pushes updates this will hitch.
- **One giant snapshot** and **one giant translation file** will both bite at real scale.
- **Persisted store holds all mock data**; schema changes wipe user state silently.
- **Dead code:** `src/features/supervisor/grid/layout.ts` has no importers (verified by grep).
- **Docs drift:** `PROJECT_STATUS.md` still describes the v1 SVG grid map; `docs/REPO_MAP.md` is more current.
- **Line endings:** working tree is CRLF with LF in git warnings; edits tooling should normalise.

## 5. Prioritised roadmap
1. Define the real API contract (OpenAPI) and make `futureApiAdapter` implement 3 methods end to end to prove the seam.
2. Split `getGridSnapshot` into tiered queries (country → governorate → delegation → houses).
3. Add Playwright smoke tests per role + a Node geometry/label test in CI.
4. Introduce an incident lifecycle model with STEG vocabulary and SAIDI/SAIFI-style KPIs.
5. Real tariff + PROSOL/net-metering logic in the Advisor (needs a domain expert's numbers).
6. Arabic + RTL.
7. Split the shared Simulation tab by role/permission.
8. Break `gridScene.ts` into camera / layers / labels / picking modules.

## 6. What this session actually did (and did not)

**Done and checked (typecheck + `verify-geo.mjs` 24/24; label-inside-polygon script 24/24):**
- **Interior label anchors.** `mapGeo.ts` now computes a true pole of inaccessibility per governorate (grid refinement on the largest ring) and uses it as the label/camera centre. Script check: all 24 label points fall inside their own governorate. Radius for camera framing was recomputed around it.
- **Zone clipping.** Delegation zone radius is capped at 0.92 × distance to the parent governorate's boundary (`boundaryDistance`), so zone pads/rims cannot overhang a neighbour. This is a *circle-in-polygon* guarantee, not true delegation polygons (those do not exist in the data).
- **Label priority.** The focused area's labels now claim slots first; existing vertical-slot collision avoidance is kept.
- **Camera plateau bug.** The camera is now clamped to at least `max(ty, tyGoal) + max(0.004, 0.06·d)` every frame, and the target height follows faster during flights (16 vs 8). *Not verified in the browser.*
- **Wheel behaviour.** Wheel zoom is damped (±90 delta, lower gain) and **clamped to the current tier**; +/- keys and zoom buttons use the same clamp. Tier changes now only happen via click, breadcrumb, Back, Esc or home.
- **Click-to-zoom steps.** Governorate click → region (existing), delegation hub click → neighbourhood (existing), house click → drawer (existing); **new:** clicking empty space below country level and a new "Back one level" HUD button step out one tier (`map.stepOut`, EN + FR).
- **Palette.** Dark: neutral graphite `#0E1013 / #14171C / #1C2028` with matching map tokens. Light: warm stone ground (`#ECE8E1` canvas) replacing the previous pink-tinted neutrals. Only `src/index.css` tokens changed; `mapTheme.ts` needed no edit because it already reads tokens. *Contrast and look not checked in a browser.*

**Added in the follow-up pass (Part 3, typecheck + build pass; Hammamet checked once in the browser, French UI, light theme):**
- **Level-3 district dressing** (`gridScene.ts` `buildStreets`, all instanced): a ground pad and boundary rim per delegation (radius capped inside the parent governorate), a plot pad under every house, a transformer compound with two cabinets at the hub, crossarms on every LV pole, and a centre-line on every street strip. Existing poles, LV feeders, service drops, PV panels, high-load bands and incident beacons/pulse are unchanged.
- **Typed MV/LV transformer** (`TransformerInfo` in `types`, built by `mockAdapter` for every neighbourhood): id from the feeder id, rating = smallest standard size (25–630 kVA) covering the area's rated capacity at 0.9 power factor. Illustrative, not STEG asset data.
- **Sub-zone stats strip** in the left HUD when a neighbourhood is focused: load, households, transformer use (load ÷ rated capacity, with kVA rating) and solar share (PV generation ÷ load). All derived from the snapshot; EN + FR.

**Still not done (be clear about this):**
- A real quarter / street-block entity layer and substation → MV feeder → transformer **hierarchy as separate typed service calls**; only the transformer field was added to the existing snapshot node.
- Distinct house archetype data beyond the existing standard / high-load / prosumer classes.
- **True sub-zone polygon borders** and **mesh-ribbon governorate borders** (rims are circles).
- **Optimal label packing** (horizontal offsets, leader lines).
- Browser checks of Dark mode, the camera clearance fix on a deep link, and mobile widths.
- Existing issue noticed: neighbourhood and governorate nodes carry `provenance: 'measured'` although the data is generated demo data; this should read Simulated.

### Update — provenance and polish pass
- **Fixed:** area roll-ups (`rollUp`), `getAreaAggregate`, regional status and the Capacity chart header now say Simulated. House meter, consumption and client KPI data remain `measured` by design, but their values are still generated by the mock adapter, so the demo as a whole is simulated. The dataset origin is `demo_seed`.
- **Fixed:** governorate borders are now ribbon meshes (width follows camera distance); label packing gained sideways slots; on phones colliding national labels are dropped; the map HUD is compacted at 375 px (verified in the browser, dark theme, no horizontal overflow).
- **Still open:** true delegation polygons, quarter / street-block service layer, light-theme mobile check, Arabic / RTL, tests.
