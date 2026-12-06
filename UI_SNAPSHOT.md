# STEG EnergyMind — UI Snapshot

A plain-text blueprint of every screen, written for UI/UX review without screenshots.
Keep it current: whenever a layout, spacing, component or page structure changes, update the matching section here in the same turn.

Stack: React 18 + TypeScript, Vite, Tailwind v4 (CSS-first tokens in `src/index.css`), Recharts, lucide icons. Hash routes: `#/section/param`.

---

## 0. Global system

**Tokens and surfaces**
- Light canvas `--canvas` (warm stone `#ECE8E1`), off-white cards (`#FCFBF8`), ink `#1B263B`, brand steel blue `#26547C`. Dark canvas is neutral graphite (`#0E1013` canvas, `#14171C` surface, `#1C2028` muted band, no blue wash); the 3D map backdrop uses matching `--map-*` tokens.
- Dark mode uses the `.dark` class on `<html>`. Every colour is a CSS variable, and no hex values appear in TSX.
- **Open-canvas language (Stage 3).** Sections sit directly on the page canvas; structure comes from whitespace, hairline rules and soft tonal bands, never from nested bordered boxes.
  - `Card` (`ui/Card.tsx`) has three variants. `open` (default): a `section-rule` (1px `--line-subtle` top rule, `pt-5`), header with no border, body with no padding. `band`: a borderless tonal surface (`band`: `rounded-xl`, `--surface` at 62% over the canvas) with `p-4 sm:p-5`. `framed`: the old bordered `card`, reserved for self-contained interactive units.
  - `MetricStrip` + `Metric`: editorial KPI strips. `metric-strip` = hairlines above and below, `py-[1.125rem]`, every metric carries a thin leading rule and `px-4`, so it wraps cleanly at any width (2 cols mobile, 3–4 on lg).
  - `row-list` (hairline between rows, no outer box) and `row-hover` (soft `--surface` 70% highlight, `rounded-lg`) for queues, logs and lists.
  - `band-strong`: an opaque `--surface` plane (Home hero). `card` (bordered, `--shadow-card`) now only frames floating units: menus, popovers, search results, the confirm dialog.
  - `InlineAlert`: tinted callout with a 2px leading tone rule (`border-l-2`, dashed for Simulated) instead of a full box. Chart tooltips: glass (`bg-surface-glass`, blur, `--line-subtle` border).
  - Page rhythm: `space-y-8`/`space-y-10` between sections; two-column layouts use `gap-x-10 gap-y-8`.
- `hairline`: lighter dividers (`--line-subtle`). `surface-glass`: a translucent, blurred HUD panel.
- `numeric`: tabular figures on every kWh, %, count and time.
- Status badges (`tone-badge`): a 10–12% tint, a 1px tinted border and high-contrast text, always with an icon (state is never shown by colour alone).
- Six node states: Normal (green), AI anomaly (amber), Confirmed fault (crimson), Power off (near-black), Under investigation (blue), Exporting solar (mint fill, green border and text, sun icon).
- Provenance badges: Measured, Estimated, Simulated, AI-Generated. With the mock adapter a "Measured" badge renders as "Simulated" (Measured only when the active service is a real API).
- Motion: `cubic-bezier(0.22,1,0.36,1)`, 160–220ms hover lifts. `prefers-reduced-motion` disables lifts and flow animations.
- Targets are at least 44px on mobile (`min-h-11`, `touch-target`). Pages must never overflow horizontally.

- Ambient backdrop (`app-ambient` on the AppShell root): three fixed, very soft radial light pools (`--ambient-a/b/c`) over `--canvas`, so pages read as a lit room without extra card chrome.
- House labels: internal IDs never show. `place()` from `useT()` turns `house_03` into "House 3" / "Maison 3" in titles, breadcrumbs, map labels, search and the drawer; incident narratives are generated with the readable label. Search accepts "House 8", "Maison 8" or `house_08`.

**Typography:** Inter. Eyebrow labels use `text-eyebrow uppercase text-ink-subtle`. Display h1 is `text-[1.75rem] sm:text-display` with `tracking-[-0.03em]`. Card titles are `text-[0.9375rem] font-semibold`.

**App shell** (`src/components/shell/AppShell.tsx`), shared by all roles:
```
┌──────────────────────── sticky top-0 h-16, max-w-7xl px-4 sm:px-6 ────────────────────────┐
│ [◆ logo] EnergyMind/role │ nav items (md+, flex-1, scroll-x) │ EN|FR|عربي ☾ 🔔*  [avatar ▾]  │
└───────────────────────────────────────────────────────────────────────────────────────────┘
│ main: mx-auto max-w-7xl px-4 sm:px-6 py-6..8                                                │
└── mobile (<md): fixed bottom tab bar, max-w-lg, items min-h-14, text-[0.7rem] ─────────────┘
```
- Header: `bg-canvas/85` with blur and a `--line-subtle` bottom hairline, so it merges with the page canvas. The mobile tab bar uses a `--line-subtle` top hairline.
- Nav item: `min-h-10 px-2.5 xl:px-3 rounded-lg` with an icon and label. The active item is `bg-primary-soft text-primary`.
- 🔔 NotificationsMenu is Client only. It is a popover listing up to 6 requests that STEG has updated, with an unread dot.
- Avatar menu (`RoleSwitcher`): 2rem portrait avatars (`RoleAvatar`, size sm) for Client, Supervisor and Admin, then "Reset demo data" and "Sign out".
- The reset icon button shows in the bar for Supervisor and Admin only.
- Toasts appear bottom-right on md+ and bottom-centre above the tab bar on mobile, `max-w-sm`.
- Width: nav labels show from 1280px (`xl`); below that the nav is icons only. Checked in FR at 1280px for all three roles: no overflow (Client is tightest, about 40px spare before the language toggle).

---

## 1. Login — `src/components/shell/LoginScreen.tsx` + `LoginStage.tsx`
Role: signed out · Route: any (shown when there is no session)

```
lg+ (≥1024):  grid [minmax(30rem,38rem) | 1fr], one continuous scene (no divider)
┌──────────── login-panel (transparent) ──────────┬──────────── login-stage (sticky, 100dvh, transparent) ┐
│ logo + byline                     EN|FR  ☾      │  3 stacked isometric layers (SVG):                    │
│                                                 │   01 HOME (house + panels) · Client                   │
│ H1 "See the grid clearly. Act with confidence." │   02 GRID (nodes + dashed links) · Shift Supervisor   │
│ subheadline                                     │   03 PLATFORM (blocks) · System Administrator         │
│ "Choose a demo account" + [Demo data] badge     │  right-side labels; mouse parallax (--px/--py)        │
│ ┌ card: avatar · name · role · desc · [1] → ┐ │  dotted background, pointer light spans whole scene  │
│ ├ role card (Supervisor)              [2] →   ┤ │                                                       │
│ └ role card (Admin)                   [3] →   ┘ │  caption bottom-left (max ~28rem)                     │
│ "No password is needed…" note                   │                                                       │
│ ─ STEG account sign-in (info block, not a form) │                                                       │
│ footer: demonstration environment note          │                                                       │
└─────────────────────────────────────────────────┴───────────────────────────────────────────────────────┘
< lg: column-reverse; the stage becomes a banner (h-19rem, sm: 26rem) under the panel
```
- Panel padding is `1.25rem` on mobile, `2rem 3rem` on sm, and `1.75rem 3.5rem` on lg. On lg screens 900px tall or shorter (the `short:` variant) it becomes `1.25rem` top and bottom.
- H1 is `text-[2.125rem] sm:text-[2.625rem]` (`short:` 2.25rem) with `leading-[1.06]`. Sections are spaced `mt-8` and `mt-6` (`short:` mt-5 and mt-4).
- Scene (lg+): the shell owns the background: a left-to-right reading veil (surface 80% → transparent by 66rem) over the stage gradient and glow, plus a slow aurora drift (`::before`, 34s). The panel and stage are transparent and the stage's pointer light is `position: fixed`, so nothing is cut at the column edge. The shell clips overflow.
- Role card (`login-role`): borderless at rest (`--surface-muted` 70% tint, no shadow); the role-accent border and glow appear only on hover/focus. Frosted (surface 84% + 10px blur) on lg; padding `0.875rem 1rem` (`short:` 0.6875rem vertical); a 3rem `RoleAvatar` portrait (`src/components/shell/RoleAvatar.tsx`: lit head-and-shoulders SVG; Client short hair, Supervisor headset, Admin glasses and longer hair; shirt in the role accent) with a small icon badge, a `login-kbd` key hint (hidden below md) and a `role-go` arrow circle.
- Interactions:
  - Clicking a card or pressing keys 1–3 signs in.
  - Hover lifts the card and highlights the matching stage layer.
  - The stage parallax follows the mouse.
  - Reduced motion makes everything static.
- Light: pale stage gradient with a steel-blue glow. Dark: deep navy stage with brighter edge highlights.
- At 1440×900 the page is exactly 900px tall, with no scroll in EN or FR, light and dark (re-checked in v3 Phase 1).
- The STEG account block stays information only (no fields).

---

## 2. Client — Home — `src/features/client/ClientHome.tsx`
Role: Client (Youssef Trabelsi, `house_03` shown as "House 3", Ariana) · Route: `#/home`

```
┌ home-hero band-strong (no border): grid lg:[5fr | 8fr] (stacks on mobile) ─────────────────────────────────────┐
│ house-stage p-5 sm:p-6, lg:border-r hairline │ [Ariana — Normal] badge      [✓ attention btn] │
│ EYEBROW greeting · date                      │ ─ hairline ───────────────────────────────────  │
│ H1 "Welcome back, Youssef" (text-[2rem])     │ "Today so far"         [Measured] [Today|7d|30d]│
│ ⌖ Ariana, Tunisia · ● meter connected ·      │ 10.2 kWh (text-[2.5rem])                        │
│   House 3                                    │ TimelineChart compact, height 248               │
│ compact IsoHouse, ONE flow: grid → home      │  (hourly = area, 7/30 days = bars)              │
│   (dashed cable down the gable wall)         │                                                  │
│   floating chip "⚡ STEG grid → home"         │ caption · "Explore consumption →"               │
│ note: electricity arrives from the grid      │                                                  │
│ [☀ What could solar do here? …        (→)]   │                                                  │
└──────────────────────────────────────────────┴─────────────────────────────────────────────────┘
┌ grid lg:[2fr | 1fr], gap-6 ─────────────────────────────────────────────────────────────────┐
│ EYEBROW "At a glance"                                   │ EYEBROW "Assistance"  [Report a problem]│
│ KPI MetricStrip grid-cols-2 lg:4 (hairlines)  │ open row-list: 3 latest requests     │
│ [Today] [Last 7 days] [Last 30 days] [Peak hour today]  │  category · REQ id · relative time│
│  each: label ↗, value text-[1.375rem], footnote delta   │  status badge  →                  │
└─────────────────────────────────────────────────────────┴───────────────────────────────────┘
```
- The hero merges the old context header and the house/chart card. No solar or battery flows are drawn: `house_03` is not a prosumer, so only grid → home shows (no ghost panels).
- The solar prompt is its own button (→ Green Advisor); the house art is not clickable.
- KPI cells are buttons (`px-5 py-4`, hover `bg-surface-hover`) that open Consumption in the matching view.
- The hero total and the KPI cells read the same series (daily, weekly or monthly) with 1 decimal, so they always match. Small totals (just after midnight) get 2-decimal axis ticks. In the hourly view the line stops at the last complete hour; the hour still being measured is an open dashed marker ("so far" in the tooltip), so a few minutes of data never reads as a drop to zero.
- Request rows open `#/assistance/REQ-…`.
- Phones: the attention button is 44px tall (`max-md:min-h-11`).

---

## 3. Client — Consumption — `src/features/client/ConsumptionPage.tsx` (+ `consumption/*`)
Role: Client · Route: `#/consumption/{daily|weekly|monthly}`

```
┌ header: H1 "Detailed consumption" + subtitle                       [Timeline | Calendar] ┐
├ MetricStrip grid-cols-2 lg:4 (hairlines): total · average/bucket · peak (date, share) · vs previous ┤
├ TIMELINE MODE ────────────────────────────────────────────────────────────────────────────┤
│ section-rule header: ◩ title + [Measured]                               [Daily|Weekly|Monthly]     │
│ legend row: Energy used · Previous period (dashed) · Peak ● · Unusual ◌      [Reset zoom]  │
│ TimelineChart height 320: Daily = area + peak/unusual dots; Weekly/Monthly = one bar per   │
│   day on a zero-based scale (peak bar amber, today's running total faint + dashed outline), │
│   drag-to-zoom (ReferenceArea), Brush h-26 when there are >8 points                         │
│ footer grid [1fr | 1fr]: "Compare with previous period" Switch | zoom hint                 │
├ open section "Unusual variations": borderless pill chips (date · kWh · higher/lower than usual) → zoom to point     ┤
│ honesty alert: whole-house only, no appliance breakdown                                     │
├ CALENDAR MODE ────────────────────────────────────────────────────────────────────────────┤
│ open section grid lg:[3fr | 1fr band aside], gap-8                                                       │
│  DayCalendar: Mon→Sun table, 30 cells h-16: date · kWh (1 decimal) · 3px bar │ aside:       │
│  heat levels 0–4 spread over COMPLETE days only (min→max); bar = kWh / highest day          │
│  today = "so far" cell (dashed outline, no fill); hatched = not yet measured;               │
│  amber inset = peak, dashed border = unusual                                                │
│  aside (selected day): date · kWh · vs 30-day average · two scaled bars                     │
│   (This day vs 30-day average, same scale) · [Measured]                                     │
│ HeatLegend · HourStrip: 24 cells h-11 (12 cols on mobile, 24 on sm+), 00/06/12/18/23 axis    │
└───────────────────────────────────────────────────────────────────────────────────────────┘
```
- The compare Switch works only in the weekly view. Daily and monthly explain why it is unavailable.
- "Unusual" means more than 1.5σ from the mean, counting complete buckets only. Today's partial bucket is never flagged.
- The tooltip shows the date or hour, kWh, the previous value, peak or unusual, and provenance.
- There is an accessible data table under every chart.
- Phones (<640px): the calendar is a fixed 7-column table (spacing 4px, cell padding 6px) so the whole week, Sunday included, fits at 390px with no scroll. Cells show the day number only (full date in the label and the aside); today's cell shows "so far" / "en cours" in place of its bar, wrapping to two lines when needed (cells are `min-h-16` on phones, fixed `h-16` from sm).

---

## 4. Client — Green Advisor — `src/features/client/GreenAdvisorPage.tsx` + `house/IsoHouse.tsx`
Role: Client · Route: `#/advisor`

```
┌ header: EYEBROW · H1 "What could solar do for your home?" · lead      [🎓 Educational estimate] ┐
├ grid lg:[7fr | 5fr], gap-6 ───────────────────────────────────────────────────────────────────┤
│ LEFT open house-stage (rounded-2xl, no border)   │ RIGHT                                         │
│ [Your home today|With solar] [Measured|Estimated]│ ┌ one soft band rail: setup → config+results ─┐ │
│ (solar only) [Midday|Evening] [Simulated flows][⏸]│ │ 3-step progress bars: 1 Solar array ·      │ │
│                                                   │ │ 2 Battery · 3 Results                       │ │
│  Cutaway IsoHouse SVG (viewBox 520×352):          │ │ step 1 (ArrayControls):                     │ │
│   roof with exactly N panels (0–24, rows of 6,    │ │  "Solar panels"            [14 panels]      │ │
│   panel length follows wattage; only newly added  │ │  [−] ───────●──────── [+]   0 … 24          │ │
│   panels animate in), open tech room (inverter,   │ │  Quick start: (6) (12) (18) chips           │ │
│   meter, battery stack of 5 kWh modules 2×3, last │ │  ☀ 6.3 kWp · about 29 m² of roof            │ │
│   module part-filled, or dashed slot), grid pole, │ │  Panel rating [400 W|450 W|550 W]           │ │
│   tree, ground plate                              │ │  Roof orientation [South|SE / SW|East/West] │ │
│   hotspots: roof · inverter · battery · house ·   │ │  + orientation hint                         │ │
│   grid (focusable <g role=button>)                │ │ step 2 (BatteryControls): Switch +          │ │
│   animated dashed flows: solar→home, →battery,    │ │  [−] slider 0–30 kWh, 1 kWh steps [+]       │ │
│   →grid, battery→home, grid→home (width = share)  │ │ step 3: results list (all Estimated)        │ │
│                                                   │ │  production (big), split bar, Your system,  │ │
│ borderless glass info panel (bottom): flow legend with       │ │  demand, self-consumption, battery, export, │ │
│  kWh/yr, or the selected part's title/body/figure │ │  coverage %, evening use covered %, CO₂     │ │
│                                                   │ │                        [← Back] [Explore ✓] │ │
│                                                   │ └─────────────────────────────────────────────┘ │
│                                                   │ open section "Understand the basics": row-list │
│                                                   │ assumptions alert (8 bullets)                  │
└───────────────────────────────────────────────────┴───────────────────────────────────────────────┘
```
- House view switch: "Your home today" (default) shows the house with no panels and only the grid → home flow, with the measured 30-day total in the glass panel and a [Measured] badge. "With solar" shows the simulated installation, its flows and an [Estimated] badge. Any array or battery change switches to "With solar". Part details show estimate figures only in the solar view.
- Live sync: every slider, stepper, preset, wattage or orientation change re-runs the estimate (previous result stays on screen while it loads), and the roof panels, battery modules and flow widths update immediately. The Evening scene shows battery → home and grid → home.
- After step 3, "Explore freely" swaps the guide for a configuration panel with the same ArrayControls and BatteryControls plus Restart guide.
- Assumptions bullets: yield, hourly profile, orientation factor, battery (90 % usable, ~90 % round trip), weather pattern (short dull spell; very large systems can read fully self-sufficient), CO₂ factor, no finance, flows illustrative.
- Interactions:
  - Clicking a hotspot or pressing Enter shows the part detail in the glass panel.
  - The scene toggle changes which flows are visible.
  - Pause stops the flow animation, and reduced motion pauses it by default.
- Shows no costs, tariffs or payback. The mint colour appears only in the prosumer badge.
- Light: pale sky gradient with slate roof `--house-roof`. Dark: navy stage with lit windows.
- Cramped: below lg the house stacks above the setup. Preset chips wrap to two lines on a 390px phone; step labels fit (FR step 1 is "Panneaux"). No horizontal overflow.

---

## 5. Client — Assistance — `src/features/client/AssistancePage.tsx`
Role: Client · Route: `#/assistance` (new request) and `#/assistance/REQ-xxxx` (detail)

```
┌ header: EYEBROW "Support" · H1 "Technical assistance" · lead       [+ Report a problem]* ┐
├ grid lg:[minmax(0,22rem) | 1fr], gap-5, items-start ─────────────────────────────────────┤
│ LEFT band rail "My requests" (sticky)      │ RIGHT (shown first on mobile)              │
│ header: title · "1 open · 2 total"         │ A) NEW REQUEST open section                         │
│ list max-h-[36rem] overflow-y-auto p-2:    │   EYEBROW "New request" · title · lead       │
│  row: glyph size-9 · category · 1-line     │   category tiles grid-cols-2 sm:3, min-h-14  │
│  description · status badge · REQ · date   │    (radio: 2rem icon chip + label in a row)  │
│  • dot = STEG left a note                  │   safety alert (only for Safety hazard)      │
│  selected = primary-soft bg + border       │   urgency Segmented (Can wait|Normal|Urgent) │
│                                            │   Description TextArea rows=5 (0/1000)       │
│                                            │   footer border-t: hint · [Send report]      │
│                                            │ B) REQUEST DETAIL open section                      │
│                                            │   (success alert "Report sent" right after)  │
│                                            │   glyph size-11 · REFERENCE REQ · category   │
│                                            │   status badge; dl 3 cols: sent · last       │
│                                            │   update · your urgency                      │
│                                            │   "Your description" (left rule quote)       │
│                                            │   PROGRESS vertical timeline:                │
│                                            │    ● submitted (createdAt, urgency text)     │
│                                            │    ● dispatched/resolved (updatedAt) + STEG  │
│                                            │      note bubble (primary-soft)              │
│                                            │    ◌ next step (dashed, undated)             │
└────────────────────────────────────────────┴──────────────────────────────────────────────┘
```
`*` The header button shows only on the detail view.
- The timeline shows only real events. It never simulates completion, and the current step has a halo ring.
- Updates from the Supervisor appear live (status, note, bell).
- Cramped: on mobile the request list sits under the form or detail.

---

## 6. Client — Energy Report — `src/features/client/EnergyReportPage.tsx`
Role: Client · Route: `#/report` (read on screen only, no PDF export)

```
┌ report-hero (rounded-2xl, px-5 py-8 sm:px-8 sm:py-10, soft radial tints) ────[Measured]┐
│ EYEBROW "Monthly energy report"                                                        │
│ H1 "Your energy in November 2026" (text-[2rem] sm:text-[2.75rem])                       │
│ lead sentence (total + change vs previous month) · small note "read on screen"          │
└────────────────────────────────────────────────────────────────────────────────────────┘
grid lg:[11.5rem | 1fr], gap-8
┌ nav (lg:sticky top-24) ┐┌ sections, space-y-14, each: "01" eyebrow + h2 + lead ──────────┐
│ 01 Overview  (active)  ││ 01 OVERVIEW open grid sm:[1.4fr|1fr|1fr] with hairline dividers  │
│ 02 Consumption evol.   ││    total 344 kWh (text-[3.25rem]) + change badge + previous value │
│ 03 Understanding pat.  ││    daily average · evening share                                  │
│ 04 Energy tips         ││ 02 EVOLUTION band: 6-month bar chart h-64 (report month solid,  │
│    other months faint), zero-based                               │
│ 05 Next month          ││    dl 3 cols: highest · lowest · six-month average                │
│ (mobile: horizontal    ││ 03 PATTERNS grid md:2: busiest day · evening window (2px left rules, no boxes)     │
│  scroll chips)         ││    (amber/grey split bar h-3), full-width neighbours card          │
│                        ││    (two bars, [Estimated])                                         │
│                        ││ 04 TIPS: open row-list [illustration 4.5rem | text]:              │
│                        ││    "Tip n of N" · title · body · 2 ruled notes (no fill):          │
│                        ││    WHY IT MATTERS (grey left rule) | TRY THIS (primary left rule) │
│                        ││ 05 NEXT MONTH grid md:2: suggested objective (−5%, kWh/day) ·     │
│                        ││    action plan (3 numbered actions) [Follow my daily use] [Solar] │
│                        ││ honesty alert                                                      │
└────────────────────────┘└───────────────────────────────────────────────────────────────────┘
```
- The nav uses scroll-spy (IntersectionObserver). Clicks scroll smoothly, or jump instantly with reduced motion. Each item is `min-h-11`.
- There is no efficiency score. The neighbour comparison is labelled Estimated.
- Cramped: on lg the nav labels wrap to 2 lines (11.5rem column). On mobile, section titles wrap above their content.

---

## 7. Shift Supervisor (visual harmonization only; layout unchanged)
Role: Shift Supervisor (Amine Ben Salem) · Nav: Grid Map · Capacity · Incidents

### 7.1 Grid Map — `src/features/supervisor/grid/GridPage.tsx` + `src/features/supervisor/map/TunisiaGridMap.tsx` (+ gridScene [lazy Three.js chunk], mapGeo, mapMeta, mapTheme, GridPanels, HouseDrawer, NodeHoverCard, GridSearch)
Route: `#/grid/{nodeId?}`
MAP view — full-bleed: the shell drops its max-width and padding for this route; the canvas fills the whole area under the top bar, edge to edge, no card or frame. Visually hidden H1 "Grid map".
```
┌ top bar (app shell) ──────────────────────────────────────────────────────────────────────┐
├───────────────────────────────────────────────────────────────────────────────────────────┤
│ ┌ glass tl ─────────────────────────┐          ┌ glass: 🔍 search ┐┌ [Map|List] ┐ [≡ legend]│
│ │ Tunisia › Sfax › El Ain           │          └──────────────────┘└────────────┘   ▼       │
│ │ National — Governorate — Street   │                         ┌ glass legend panel 18rem ┐│
│ └───────────────────────────────────┘                         │ focus name · homes · kW  ││
│                                                               │ NODE STATES (hint)       ││
│        studio backdrop: radial gradient --map-horizon/--map-sky/--map-sea               ││
│        Tunisia only, floating relief on a darker plinth rim + soft ground shadow         ││
│        (no basemap, no tiles, no neighbouring countries)        │ 6 toggle rows: icon ·    ││
│                                                               │ state · count (filter)   ││
│   NATIONAL: 24 governorates extruded (height ∝ √ feeder load), state-tinted tops,       ││
│     crisp border lines, hover lift + glow; substations (hex pillars); flowing curved     ││
│     arcs between each substation and its 2 nearest; pulsing beacons on alerting ones;   ││
│     glass name pills (state dot) with collision culling (alerts win)                    ││
│   GOVERNORATE: camera dives in; neighbours recede to --map-dim; delegation hubs (state  ││
│     discs), flowing feeders from the regional substation, delegation pills (state icon) ││
│   STREET: street strips per block; homes face the street on both sides (gabled roof in  ││
│     state colour); angled PV panels on prosumers; taller body + --map-highload band on  ││
│     high-load contracts; pulsing beacon above incident/alert homes; transformer at hub; ││
│     flowing service drops hub → street → home; selected home ringed in --map-glow       ││
│                                                                              ┌ glass ┐ │
│                                                                              │ + − ▢ ⌂│ │
│ ┌ glass bl: honesty note (level-specific) · ☀ solar note (street) · help (lg+) ┐ └──────┘ │
│ └──────────────────────────────────────────────────────────────────────────────┘ geoBoundaries · Demo data │
└───────────────────────────────────────────────────────────────────────────────────────────┘
LIST view (normal page padding): PageHeader (H1 + description + search) · GridStatsBar (open strip between hairlines) ·
  grid lg:[1fr | 17rem], gap-x-10: open section with breadcrumb title + [Map|List] + GridListView (row-list, row-hover) │ legend on a band
HouseDrawer: right slide-over (Drawer; header/footer use `--line-subtle` hairlines, body `py-5`; the imported reading is a dashed 2px left rule, not a box): state badge, meter ID, last reading time, active power, voltage, export now,
  today's energy, imported reading, honesty note; linked incident → [Open incident] (primary, full width)
```
- Semantic zoom runs both ways: wheel/pinch (zoom about the cursor), drag to pan, right/Shift-drag or two-finger twist to rotate and tilt, clicks on governorates, pills, hubs and homes. When the camera settles, the breadcrumb follows it. Breadcrumb, search (24 governorates, 70 delegations, 560 homes), deep links and ⌂ glide the camera (zoom-out-and-in arc). Esc goes up a level; arrow keys and +/− work when the map has focus.
- Camera: critically damped springs, bounded to Tunisia (target clamp, max zoom-out ≈ 1.2× the national framing, drawn back to the centre when far out).
- NodeHoverCard (desktop, pointer-events none, w-72 glass): flips and clamps inside the viewport. Governorate: homes, load, feeder utilisation, solar now, energy profile, substation, state chips. Delegation: same with feeder ID. Home: contract class, power, voltage, export, installed PV, feeder, street block + side (illustrative), incident ID.
- Legend panel toggles a state filter: non-matching homes, hubs and governorates recede to the dim tone; "Show all states" clears it. Key rows explain the PV, high-load and beacon marks.
- Honesty: hubs and substations are approximate; feeders, street blocks and lots are illustrative (HUD note). Badge "geoBoundaries · Demo data".
- Colours: read at runtime from `--st-*` and `--map-*` tokens (incl. `--map-plinth`, `--map-highload`, `--map-street`, `--map-shadow`); the theme switch repaints instantly. Reduced motion: no flowing lines, static beacons, camera jumps.
- Phones: HUD row wraps (search and view switch on the second line), legend panel full width minus margins, controls and labels with 44px hit areas, note above the bottom nav; help text only from lg.
- No WebGL → InlineAlert with the view switch (List keeps working).
- The search popover is a `card` listbox (`max-h-80`).

### 7.2 Capacity — `src/features/supervisor/CapacityPage.tsx`
Route: `#/capacity`
```
┌ PageHeader (H1 + description)                                                          ┐
├ toolbar (no card): [Area Select lg:w-80]                       [24h|7d|30d|1y|10y]      ┤
├ MetricStrip (hairlines, no box), lg cols [1.4fr|1fr|1fr|1fr]:            ┤
│   PEAK LOAD (lead, text-[2.25rem], time below) · average load · peak solar · max exporting│
├ open section "Load and green energy" + [Measured]/[Simulated]: pill toggles (rounded-full) for  ┤
│  4 series + capacity-limit legend; chart h-80, left % axis in 25% steps (0–125%),       │
│  right kW axis same tick count, 100% limit line                                         │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

### 7.3 Incidents queue — `src/features/supervisor/IncidentsPage.tsx`
Route: `#/incidents`
```
┌ PageHeader "Incidents & client requests"                                                ┐
├ count MetricStrip grid-cols-2 lg:4 (hairlines): awaiting decision · active ┤
│   · critical & active · open client requests (label above, 1.75rem tone-coloured number) │
├ band filter bar: [Active|Awaiting|Closed|All]  priority chips (Low/Med/High/Critical)   [search] ┤
│   [All sources ▾]; info alert "priorities set by AI"                                     │
│   list rows (divide-y hairline): priority · status · source · request-status badges;     │
│   title (font-semibold); "INC · house · place · relative time"; client excerpt;          │
│   right: "AI confidence 78%" + chevron                                                    │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

### 7.4 Incident detail — `src/features/supervisor/IncidentDetailPage.tsx` (+ DecisionBar, RequestReplyPanel)
Route: `#/incidents/INC-xxxx`
```
[← Back to queue]
┌ open header (no box): badges · H1 title · INC · ⌖ house/place · detected time · [View on grid map] ┐
├ amber notice: the AI assessment is a simulated suggestion ─────────────────────────────────┤
├ grid lg:[1fr | 22rem], gap-5 ──────────────────────────────────────────────────────────────┤
│ card "AI assessment" [AI-generated]           │ (sticky column)                            │
│  [auto|1fr]: confidence gauge 78% · summary   │ band "Supervisor decision": borderless tiles│
│  "Why the AI flagged this": 3 factors with    │  h-12+ (Approve · Dispatch inspection ·    │
│   influence bars                              │  Reject/Override); comment TextArea, flag  │
│  AI recommendation: left rule (border-l-2     │  Switch, [Cancel] [Confirm]                │
│  primary, no fill)                            │                                            │
│ card "Similar past cases" md:3 columns split  │ card "Client request" (when linked):       │
│  by hairlines (no inner boxes), % similar     │  category · REQ · client urgency · quote;  │
│ card "Decision history" (timeline)            │  note TextArea; [Dispatch] [Resolve]       │
│                                               │ card "Decision history"                    │
└───────────────────────────────────────────────┴────────────────────────────────────────────┘
```
- There is no raw SHAP JSON and no physics or evidence card.
- Every decision writes an audit entry and updates the Client view immediately.

### 7.5 Test & Simulation — `src/features/simulation/SimulationPage.tsx` (Admin only; a supervisor opening #/simulation is redirected to #/grid)
Route: `#/simulation`
```
┌ PageHeader + [Simulated] notice alert ──────────────────────────────────────────────┐
├ grid xl:[3fr | 2fr], gap-5 ──────────────────────────────────────────────────────────┤
│ CsvImportCard: [⬇ Template]; file input (.csv); validation │ ScenarioCard: scenario    │
│  preview table (line · meter · house · …, numeric cols);   │  Select, details dl       │
│  accepted/rejected counts; [Discard] [⬆ Import]            │  sm:2, [⚡ Trigger] danger │
└────────────────────────────────────────────────────────────┴───────────────────────────┘
```
- Cramped: the preview table scrolls horizontally on small screens (no wrapper box; rejected rows use a crimson 2px left rule).

---

## 8. System Administrator (visual harmonization only; layout unchanged)
Role: System Administrator (Sarra Mansouri) · Nav: AI Pipeline · Monitoring · Audit Logs · Test & Simulation

### 8.1 AI Pipeline — `src/features/admin/PipelinePage.tsx`
Route: `#/pipeline/{incidentId?}`
```
┌ PageHeader ─────────────────────────────────────────────────────────────────────────┐
├ grid lg:[20rem | 1fr], gap-5 ─────────────────────────────────────────────────────────┤
│ band rail "Incidents" (h-[32rem], │ open section: selected incident run                      │
│  scrollable, selectable rows)      │  4 stages grid md:4: Detection → Confidence        │
│                                    │  Calibration → Evidence → Narrator (step n,        │
│                                    │  duration, version)                                │
│                                    │  timing bars grid [9rem | 1fr | 4.5rem]            │
└────────────────────────────────────┴───────────────────────────────────────────────────┘
```

### 8.2 Platform Monitoring — `src/features/admin/MonitoringPage.tsx`
Route: `#/monitoring`
```
┌ PageHeader                                    ● live · refreshes every N s (ping dot) ┐
├ status alert: all operational / N degraded                                            ┤
├ 5 open service sections grid 1 / sm:2 / xl:3, gap-x-10 gap-y-8 (top hairline each):                   ┤
│   icon tile size-10 · service name · role · Health badge                              │
│   dl grid-cols-2: p95 latency · uptime                                                 │
└────────────────────────────────────────────────────────────────────────────────────────┘
```
- There is no User Management, Running Cost or F1/benchmark card.

### 8.3 Audit Logs — `src/features/admin/AuditPage.tsx`
Route: `#/audit`
```
┌ PageHeader ─────────────────────────────────────────────────────────────────────────┐
├ band filter bar: [🔍 search] [All roles|Client|Shift Supervisor|System Administrator] [All actions ▾]
│  "N entries"; table: TIME · ACTOR (name + role) · ACTION · TARGET (Request/Incident id)│
│  · REASON / COMMENT; rows divided by hairlines                                        │
└────────────────────────────────────────────────────────────────────────────────────────┘
```
- Cramped: below md the table scrolls horizontally and the role Segmented wraps under the search.

---

## 9. Cross-cutting checks
- Language: EN and FR switch instantly with identical key sets. FR strings run about 15–25% longer, so check nav, KPI footnotes and legend hints.
- Theme: Light is the default and Dark is a toggle. Charts, house SVG, stage and heatmap all use CSS variables.
- Reset Demo Data restores the baseline and clears imports and scenarios, but keeps the theme and language.
- Loading states are skeleton blocks (`LoadingBlock`). Empty states use `EmptyState`. Pages are lazy-loaded behind a `Suspense` skeleton.

## Grid map camera controls (update)
- Controls stack (bottom, glass): Back one level (arrow-left, only below national level) · Zoom in · Zoom out · 2D/3D · Home. Clicking empty map space below national level also steps up one tier. Wheel zoom stays inside the current tier (country / governorate / sub-zone) and never changes tier by itself.

## Grid map — sub-zone view (update)
- When a neighbourhood is focused, the top-left breadcrumb glass panel gains a hairline-separated stats strip (2 columns on phones, 4 from 640px): Load · Households · Transformer use (% and kVA rating) · Solar share. Values come from the grid snapshot.
- Street-level scene: a ground pad with a thin rim per sub-zone (never past its governorate border), a plot pad under each house, centre-lines on streets, crossarms on LV poles, and a transformer compound with two cabinets at the hub.

## Grid map — borders, labels, phones (update)
- Governorate borders are real ribbon meshes whose width follows camera distance (hairline at street level, clear at national level), on top of the relief.
- Label tiers are strict: National shows governorate names only; Governorate shows only the focused governorate's delegation pills and its substation pill; Street shows only the focused sub-zone's transformer pill (name + kVA) plus pills for its alerting / selected homes.
- Labels anchor on the real top of what they name (plateau, hub tank, roof). A 2D box solver checks each pill against the other pills and the live HUD rectangles (top bar, stats strip, incidents panel, legend, controls, note), tries bounded nudges (≤ 4 rows nationally, 3 below), and draws a 1px leader line with an anchor dot for any nudged pill. A pill that still cannot fit is hidden, never overprinted (at national zoom, Siliana is the one hidden name).
- Sub-zone dive: clicking a delegation hub flies in over ~850 ms on one eased curve; the look-at point follows camera distance so the hub holds its screen position during the dive, then the district settles centred in the free width (clear of an open Urgent Incidents panel). Stepping out retraces the same path.
- Phones (<768px): the right HUD column spans the row, so search (flex-1), Map/List switch and legend toggle share one line; the Urgent Incidents pill sits under it, right-aligned.
- Capacity page: the chart header shows one Simulated badge (grid aggregates are generated by the demo adapter).

## Grid map — five-level click-to-zoom ladder (update)
- Ladder: L1 National → L2 Dispatch zone → L3 Governorate → L4 Delegation → L5 Street. The top-left breadcrumb glass panel and a 5-step level list follow it; a hairline stats strip adapts per level (zones / delegations / sectors / buildings at L1; sectors, buildings, load at L3–L4; load, buildings, transformer use, PV export, active faults at L5). Back one level, Esc (focus inside the map), breadcrumb crumbs and a click on empty backdrop all step out one level. Wheel zoom stays inside the active level's band.
- Relief: each governorate is a micro-inset plateau (~0.988 scale about its interior centre) with a small bevelled top, standing on a dark recessed plinth. No border ribbons or hairlines.
- Labels (strict per level, flush-centred on the top face at the visual interior centre): L1 only the 7 dispatch zones; L2 only that zone's governorates; L3 only delegation pills (name + connectivity); L4 sector pills (name + load %) and the Poste MT/BT pill; L5 only hovered/selected/incident building pills and the transformer pill. Collisions use bounded nudges with a leader line and avoid the HUD rectangles.
- L3 delegations and L4 sectors are illustrative clipped-Voronoi tiles coloured by connectivity (Smart AMI / Legacy electrified / Unconnected, each with a dot and text label). L4 draws the poste and 2–5 sector feeders. L5 is a lazy InstancedMesh street patch (roads, plots, LV poles and conductors, buildings, rooftop PV, incident beacons; unconnected lots have no service drop), disposed on step-out. The camera re-frames once the patch data arrives.
- Legend gains a connectivity key and an HTB backbone key (400/225/150/90 kV); the note line states the layout is illustrative and simulated. The incident "locate" jump still opens the legacy street view and house drawer.

## Grid map — L1/L2/L5 rework and flight engine (update, 2026-12-06)
- Legacy v1 street view, `data-node` labels and the 3-level distance ladder are gone: the map is only the five-level ladder. Esc steps out one level from anywhere (canvas, header or HUD buttons); it is ignored only while typing in an input/textarea/select or while the house drawer or a dialog is open.
- Camera: every move is one flight from the live pose. Long hops (zone to zone, incident jumps) arc up and over; drill-downs glide as a grounded dolly. Old labels fade out over the first quarter, geometry crossfades in the middle half, new labels fade in over the last quarter. A new click mid-flight re-targets smoothly. L5 waits for the street patch so its framing is exact (no snap). Framing projects the target into the HUD-free rectangle and picks, per corner panel, whether to clear it from the top/bottom or the side.
- L1 National: bevelled relief tinted by the 7 dispatch zones (subtle tonal accents), arched 400/225 kV lines with pulses, ringed border pins for the illustrative Algeria/Libya ties (no neighbouring land drawn), a quiet sea pool. Hovering a zone lifts and brightens it and lights its lines. Labels: exactly 7 zone pills — name, simulated MW, red pulsing dot when an alert is open. Pills are packed vertically or sideways with a leader line.
- L2 Dispatch zone: the other 6 zones dim and desaturate; the active zone lifts. Postes sources (HTB/HTA) yards with tanks and gantry, 150/90 kV feeder arcs with pulses. Labels: only that zone's governorates — state icon, name, simulated MW; hover shows the node card.
- L3/L4 unchanged, except the L4 transformer post markers and L3 feeder tubes fade out on the way into L5.
- L5 Street diorama: plinth with a soft fade edge, asphalt roads with lane dashes, curbs, sidewalks and crosswalks, parcels (fields/palms/trees on vacant lots). Four styles: urban towers/blocks, coastal white villas with blue accents, rural farmhouses with courtyard walls, Saharan ochre oasis houses with stepped upper floors and palms. Poste MT/BT kiosk with a fenced yard and pulsing beacon; LV poles, conductors and service drops with pulses (reversed from PV prosumers, none for unconnected lots, fault tone on faulted streets). Connectivity labels: "Smart AMI", "Electrified — No AMI / Électrifié — Sans AMI", "Unconnected / Non raccordé". Labels: transformer pill plus only the hovered, selected or incident building pill.
- Urgent incidents "Locate": resolves the home to zone → governorate → delegation → sector and flies straight into the L5 diorama with the stand-in building ringed and an "Incident · House N · state" pill (click opens the home drawer).
- Legend adds keys for dispatch-zone tint, border ties, postes sources, Poste MT/BT kiosk and smart meter.

## Grid map — National Overview, L1–L4 hover cards, and status legend (update, 2026-12-06)
- **National Overview (`TierOverview.tsx` `NationalStrip`):** shown in the L1 HUD with three hairline-separated columns — Regional health (`nominal/total` nominal + status chips), Demand (`MW` + Solar PV `MW` and producing sites), and Alerts & coverage (singular/plural active incident count + Smart AMI / Legacy / Unconnected % shares), plus a `simulated` footer.
- **L1–L4 Hover Cards (`ZoneCard` in `TierOverview.tsx`, `TierCard` in `TunisiaGridMap.tsx`):** backend-strict clamped glass tooltips showing operational status badge (`--map-tier-*` dot), child count + status chips (L1–L3), load, PV export & producing sites, rated MVA & utilization %, connectivity breakdown, singular/plural active incident count, and `simulated` / `legacy load estimated` / `Click to open` footer.
- **Status Legend:** `Surface colour = operational status` with 5 status dots and descriptions (Critical, Stress, Nominal, Legacy, Unconnected) matching the 3D relief surface colours.


### Phase 2 addendum (Arabic / mobile)
- Language switcher: EN / FR / عربي. Arabic sets `dir="rtl"`: nav, drawers, HUD anchoring and bottom tabs mirror; charts and the Grid Map canvas stay left-to-right.
- Grid Map below 768 px: breadcrumb + levels + stats collapse into one summary chip (level name + active incidents) that expands on tap; search sits on its own row; bottom-tab labels wrap to two lines; interactive controls are at least 44 px (Brush traveller hidden on phones).

### Phase 4 addendum (design polish, 2026-12-06)
- **State palette (`index.css`):** Normal is now a calm slate neutral (`--st-normal-*`), no longer green, so it never competes with Exporting solar (mint/forest) or alerts. Success (resolved, saved) keeps the green through new `--ok-*` tokens behind `--color-success*`. Map surfaces use dedicated `--map-tier-*` values: Normal slate, Stress a lighter amber (light) or muted bronze (dark, no luminous mustard), Critical crimson, Legacy and Unconnected neutrals. Colour is still paired with icon and label everywhere. Text pairs: Normal ink on soft 6.8:1 light / 8.2:1 dark, white on fill 5.4:1, dark-on-fill 6.1:1.
- **Grid Map level 1 framing:** the national panel is a single narrow column (16rem metrics) on desktop (>=768px), so the camera frames Tunisia beside it instead of below it; the country is about 20% taller on screen at 1440x900. Phones are unchanged (the stacked HUD chips set the limit).
- **Relief legend:** the legend panel opens with a "Flatten relief" switch whose description reads "Height = feeder load. Taller areas carry more HTA feeder load; it is not altitude." The switch flattens every plateau to base height; it is independent of the 2D/3D camera button.
- **Consumption hourly chart:** the running hour is a solid dot with a halo at the end of the line, joined to the last complete hour by a dashed link. A legend line below the chart reads "Hour in progress" and the tooltip says "Hour in progress · so far".
- **Energy Report outline:** below lg the section outline is a sticky bar under the app header (top-16, glass background, hairline border); the active chip scrolls into view. On lg it stays the sticky left rail.
- **Loading:** every lazy page uses `PageSkeleton` (title, lead, 3-up KPI row, main block); the Grid Map uses a full-bleed variant.
- **Consistency fixes:** admin pages and Incident Detail page rhythm `space-y-5/6` -> `space-y-8` (same as Incidents, Capacity, Simulation); filter chips font 0.8125rem in Advisor and Incidents (was text-xs / text-sm, Consumption and Capacity already used 0.8125rem); Assistance request rows `rounded-xl` -> `rounded-lg` (all other list rows).
