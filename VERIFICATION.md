# Verification report

Everything below was run on the final code before delivery. The build environment had **no access
to the npm registry**, so the checks used locally available tooling plus small stand-ins for the
packages that could not be installed. Run `npm install && npm run typecheck && npm run build` on
your machine for the canonical toolchain check.

| # | Check | Tooling | Result |
|---|---|---|---|
| 1 | Strict type-check of all 63 source files (~12025 lines): `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals/Parameters`, `verbatimModuleSyntax`, `erasableSyntaxOnly` | TypeScript 7.0 (stricter than the pinned 5.8) with type definitions for React 18, Zustand 5, Recharts 2.15 and Lucide written to match the real packages' signatures | **0 errors** |
| 1b | `vite.config.ts` type-check | TypeScript + `@types/node` | **0 errors** |
| 2 | CSS build: tokens, `@theme`, `@utility`, `@custom-variant dark` | Real Tailwind CSS 4.3 compiler | Compiles; **every class used in the code produces a rule**; the default palette is absent |
| 3 | Data-layer assertions: 64 houses in all 6 states, search, aggregates, all 5 capacity ranges, KPIs, solar estimate, report, Client→Supervisor loop (submit → dispatch → resolve, with node state changes), decision rules (reject needs a comment, invalid transitions refused), scenarios, CSV (accepted + rejected = total, per-row reasons, header errors), audit trail, reset keeps preferences | Node + esbuild | **All passed** |
| 4 | Graph layout: every focus level (country, 3 regions, 8 neighbourhoods) × radial/stacked — no overlapping nodes or labels, all within the canvas | Node | **24/24 layouts clean** |
| 5 | End-to-end in headless Chrome: login; every page of all 3 roles; consumption views; advisor reacts to inputs; form validation; live two-way loop (client sees dispatch and the supervisor's note); grid drill-down, hover card, search `house_08`, list view; **closing the drawer keeps the zoom and hierarchy**; decision bar (reject requires a comment, dispatch); capacity ranges and series toggles; CSV upload → preview (2 accepted / 3 rejected with reasons) → import; scenario → La Marsa shows Power off; admin pages and audit search; **FR + dark** on every page with **no raw translation keys**; reload keeps session and preferences; reset; recovery from corrupted storage | Playwright + Chrome, React 19 runtime | **Passed, 0 console errors, 0 page errors** |
| 6 | Mobile (390×844, touch): no horizontal overflow on any of 13 pages; **no tappable control under 44×44 px**; graph nodes ≈ 98×121 px | Playwright | **Passed** |
| 7 | Hygiene: no hex colours outside `index.css`/`index.html`; no TODO/FIXME; no `any`; no inline `tx()`; no UI imports of adapters; UI never touches store data directly | grep | **Clean** |
| 8 | Translations: 1126 EN keys; FR typed as `Record<TranslationKey, string>` | TypeScript | **Complete** |
| 9 | Contrast: every text/background token pair in both themes | WCAG formula | **≥ 4.5:1 for text** |

## Bugs found and fixed during verification
- On mobile, the screen-reader data tables under charts made the Capacity page 804 px wide, because tables ignore `width: 1px`. They are now wrapped in an `sr-only` block.
- On the Monitoring page at 390 px, grid items grew to their minimum content width. Every responsive grid now has a `grid-cols-1` base.
- Language buttons and segmented controls were 40 px tall on mobile; they are now at least 44 px.
- Graph edges crossed node labels. Labels now sit on the side away from the centre and have a background halo. Mobile edges are routed along a central spine.
- On mobile, a centred third node overlapped the labels of the row above by 4 px. The row gap was increased.
- The header navigation was clipped at about 1360 px. It is now icon-only (with labels for screen readers and tooltips) below 1280 px.

## Not covered here
- Real Recharts rendering: chart *data mapping, formatters and tooltips* ran through a stand-in, but the drawn SVG charts were not inspected visually.
- Lucide icon glyphs: all 77 icon names are standard lucide-react exports, but they were rendered as placeholders here.
- A real `vite build` and `npm install` dependency resolution.
