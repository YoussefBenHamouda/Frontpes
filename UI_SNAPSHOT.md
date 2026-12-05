# STEG EnergyMind — UI Snapshot

A plain-text blueprint of every screen, written for UI/UX review without screenshots.
Keep it current: whenever a layout, spacing, component or page structure changes, update the matching section here in the same turn.

Stack: React 18 + TypeScript, Vite, Tailwind v4 (CSS-first tokens in `src/index.css`), Recharts, lucide icons. Hash routes: `#/section/param`.

---

## 0. Global system

**Tokens and surfaces**
- Light canvas `--canvas` (STEG `#EEE5E9`), white cards, ink `#1B263B`, brand steel blue `#26547C`.
- Dark mode uses the `.dark` class on `<html>`. Every colour is a CSS variable, and no hex values appear in TSX.
- `card`: `rounded-xl`, 1px `--line` border, `--shadow-card` (an inset top highlight plus a 1px shadow).
- `hairline`: lighter dividers (`--line-subtle`). `surface-glass`: a translucent, blurred HUD panel.
- `numeric`: tabular figures on every kWh, %, count and time.
- Status badges (`tone-badge`): a 10–12% tint, a 1px tinted border and high-contrast text, always with an icon (state is never shown by colour alone).
- Six node states: Normal (green), AI anomaly (amber), Confirmed fault (crimson), Power off (near-black), Under investigation (blue), Exporting solar (mint fill, green border and text, sun icon).
- Provenance badges: Measured, Estimated, Simulated, AI-Generated.
- Motion: `cubic-bezier(0.22,1,0.36,1)`, 160–220ms hover lifts. `prefers-reduced-motion` disables lifts and flow animations.
- Targets are at least 44px on mobile (`min-h-11`, `touch-target`). Pages must never overflow horizontally.

**Typography:** Inter. Eyebrow labels use `text-eyebrow uppercase text-ink-subtle`. Display h1 is `text-[1.75rem] sm:text-display` with `tracking-[-0.03em]`. Card titles are `text-[0.9375rem] font-semibold`.

**App shell** (`src/components/shell/AppShell.tsx`), shared by all roles:
```
┌──────────────────────── sticky top-0 h-16, max-w-7xl px-4 sm:px-6 ────────────────────────┐
│ [◆ logo] EnergyMind/role │ nav items (md+, flex-1, scroll-x) │ EN|FR  ☾  🔔*  [avatar ▾]  │
└───────────────────────────────────────────────────────────────────────────────────────────┘
│ main: mx-auto max-w-7xl px-4 sm:px-6 py-6..8                                                │
└── mobile (<md): fixed bottom tab bar, max-w-lg, items min-h-14, text-[0.7rem] ─────────────┘
```
- Nav item: `min-h-10 px-2.5 xl:px-3 rounded-lg` with an icon and label. The active item is `bg-primary-soft text-primary`.
- 🔔 NotificationsMenu is Client only. It is a popover listing up to 6 requests that STEG has updated, with an unread dot.
- Avatar menu (`RoleSwitcher`): three role-coloured orbs (Client, Supervisor, Admin), then "Reset demo data" and "Sign out".
- The reset icon button shows in the bar for Supervisor and Admin only.
- Toasts appear bottom-right on md+ and bottom-centre above the tab bar on mobile, `max-w-sm`.
- Cramped: at 1440px with FR labels the nav is close to full (the FR report label was shortened to "Mon bilan"). Below about 1280px the nav scrolls horizontally.

---

## 1. Login — `src/components/shell/LoginScreen.tsx` + `LoginStage.tsx`
Role: signed out · Route: any (shown when there is no session)

```
lg+ (≥1024):  grid [minmax(30rem,38rem) | 1fr]
┌──────────── login-panel (38rem max) ────────────┬──────────── login-stage (sticky, 100dvh) ────────────┐
│ logo + byline                     EN|FR  ☾      │  3 stacked isometric layers (SVG):                    │
│                                                 │   01 HOME (house + panels) · Client                   │
│ H1 "See the grid clearly. Act with confidence." │   02 GRID (nodes + dashed links) · Shift Supervisor   │
│ subheadline                                     │   03 PLATFORM (blocks) · System Administrator         │
│ "Choose a demo account" + [Demo data] badge     │  right-side labels; mouse parallax (--px/--py)        │
│ ┌ role card: orb · name · role · desc · [1] → ┐ │  dotted background, radial glow                       │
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
- Role card (`login-role`): padding `0.875rem 1rem` (`short:` 0.6875rem vertical), a role orb with a small icon badge, a `login-kbd` key hint (hidden below md) and a `role-go` arrow circle.
- Interactions:
  - Clicking a card or pressing keys 1–3 signs in.
  - Hover lifts the card and highlights the matching stage layer.
  - The stage parallax follows the mouse.
  - Reduced motion makes everything static.
- Light: pale stage gradient with a steel-blue glow. Dark: deep navy stage with brighter edge highlights.
- At 1440×900 the page is exactly 900px tall, with no scroll in EN or FR.

---

## 2. Client — Home — `src/features/client/ClientHome.tsx`
Role: Client (Youssef Trabelsi, `house_03`, Ariana) · Route: `#/home`

```
┌ context header ────────────────────────────────────────────────────────────────────────────┐
│ EYEBROW greeting · date                                                  [◷ N open requests]│
│ H1 "Welcome back, Youssef"                                                (attention button) │
│ ⌖ Ariana, Tunisia · ● meter connected · house_03 · [Ariana — Normal] badge                  │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
┌ hero card: grid lg:[5fr | 8fr] (stacks on mobile) ──────────────────────────────────────────┐
│ house-stage button (min-h-64, p-5, r-border)│ "Today so far"  [Measured] [Today|7 days|30 d] │
│  EYEBROW "Your home"                        │ 10.2 kWh (text-[2rem])                          │
│  compact IsoHouse SVG (ghost 5 kWp panels)  │ TimelineChart compact, height 232               │
│  "What could solar do here?" + body   (→)   │ caption · "Explore consumption →"               │
└─────────────────────────────────────────────┴───────────────────────────────────────────────┘
┌ grid lg:[2fr | 1fr], gap-6 ─────────────────────────────────────────────────────────────────┐
│ EYEBROW "At a glance"                                   │ EYEBROW "Assistance"  [Report a problem]│
│ KPI strip grid-cols-2 lg:4, gap-px on bg-line (rounded-xl) │ card: 3 latest requests          │
│ [Today] [Last 7 days] [Last 30 days] [Peak hour today]  │  category · REQ id · relative time│
│  each: label ↗, value text-[1.375rem], footnote delta   │  status badge  →                  │
└─────────────────────────────────────────────────────────┴───────────────────────────────────┘
```
- KPI cells are buttons (`px-5 py-4`, hover `bg-surface-hover`) that open Consumption in the matching view.
- The hero total and the KPI cells read the same series (daily, weekly or monthly) with 1 decimal, so they always match.
- The house button opens the Green Advisor. Request rows open `#/assistance/REQ-…`.
- Delta colours are amber for more use and green for less, always with a sign and text.
- Cramped: on md, long FR delta footnotes wrap to 2 lines and request titles truncate.

---

## 3. Client — Consumption — `src/features/client/ConsumptionPage.tsx` (+ `consumption/*`)
Role: Client · Route: `#/consumption/{daily|weekly|monthly}`

```
┌ header: H1 "Detailed consumption" + subtitle                       [Timeline | Calendar] ┐
├ summary strip grid-cols-2 lg:4 (gap-px): total · average/bucket · peak (date, share) · vs previous ┤
├ TIMELINE MODE ────────────────────────────────────────────────────────────────────────────┤
│ card header: ◩ title + [Measured]                               [Daily|Weekly|Monthly]     │
│ legend row: Energy used · Previous period (dashed) · Peak ● · Unusual ◌      [Reset zoom]  │
│ TimelineChart height 320: area + gradient, peak dots, dashed unusual dots,                 │
│   drag-to-zoom (ReferenceArea), Brush h-26 when there are >8 points                         │
│ footer grid [1fr | 1fr]: "Compare with previous period" Switch | zoom hint                 │
├ card "Unusual variations": chips (date · kWh · higher/lower than usual) → zoom to point     ┤
│ honesty alert: whole-house only, no appliance breakdown                                     │
├ CALENDAR MODE ────────────────────────────────────────────────────────────────────────────┤
│ card grid lg:[3fr | 1fr], p-5 gap-6                                                        │
│  DayCalendar: Mon→Sun table, 30 cells h-14 (date + kWh) │ aside: selected day detail       │
│  heat levels 0–4, hatched = not yet measured, amber inset = peak, dashed = unusual          │
│ HeatLegend · HourStrip: 24 cells h-11 (12 cols on mobile, 24 on sm+), 00/06/12/18/23 axis    │
└───────────────────────────────────────────────────────────────────────────────────────────┘
```
- The compare Switch works only in the weekly view. Daily and monthly explain why it is unavailable.
- "Unusual" means more than 1.5σ from the mean, counting complete buckets only. Today's partial bucket is never flagged.
- The tooltip shows the date or hour, kWh, the previous value, peak or unusual, and provenance.
- There is an accessible data table under every chart.
- Cramped: the calendar table has `min-w-[22rem]` and scrolls horizontally inside its card on very narrow phones.

---

## 4. Client — Green Advisor — `src/features/client/GreenAdvisorPage.tsx` + `house/IsoHouse.tsx`
Role: Client · Route: `#/advisor`

```
┌ header: EYEBROW · H1 "What could solar do for your home?" · lead      [🎓 Educational estimate] ┐
├ grid lg:[7fr | 5fr], gap-6 ───────────────────────────────────────────────────────────────────┤
│ LEFT card house-stage (lg:sticky top-20)          │ RIGHT                                         │
│ [Midday|Evening]          [Simulated flows] [⏸]  │ ┌ guided setup card ─────────────────────────┐ │
│                                                   │ │ 3-step progress bars: 1 Solar size · 2     │ │
│  Cutaway IsoHouse SVG (viewBox 520×352):          │ │ Battery · 3 Results                         │ │
│   roof with N panels (kWp×1000/400), open tech    │ │ step 1: 3 capacity cards grid-cols-3,       │ │
│   room (inverter, meter, battery or dashed slot), │ │  min-h-28 (kWp, panel count, roof area)     │ │
│   grid pole + cable, tree, ground plate           │ │ step 2: battery Switch + 5–15 kWh slider    │ │
│   hotspots: roof · inverter · battery · house ·   │ │ step 3: results list (all Estimated)        │ │
│   grid (focusable <g role=button>)                │ │  production (big), split bar direct/battery/│ │
│   animated dashed flows: solar→home, →battery,    │ │  grid + legend, demand, self-consumption,   │ │
│   →grid, battery→home, grid→home (width = share)  │ │  battery contribution, export, coverage %,  │ │
│                                                   │ │  CO₂ avoided           [← Back] [Explore ✓] │ │
│ glass info panel (bottom): flow legend with       │ └─────────────────────────────────────────────┘ │
│  kWh/yr, or the selected part's title/body/figure │ card "Understand the basics": 5 <details> rows │
│                                                   │ assumptions alert (5 bullets)                  │
└───────────────────────────────────────────────────┴───────────────────────────────────────────────┘
```
- After step 3, "Explore freely" swaps the guide for a configuration panel (segmented kWp, battery Switch and slider, Restart guide).
- Interactions:
  - Clicking a hotspot or pressing Enter shows the part detail in the glass panel.
  - The scene toggle changes which flows are visible.
  - Pause stops the flow animation, and reduced motion pauses it by default.
- Shows no costs, tariffs or payback. The mint colour appears only in the prosumer badge.
- Light: pale sky gradient with slate roof `--house-roof`. Dark: navy stage with lit windows.
- Cramped: below lg the house stacks above the setup. The glass panel's two legend columns wrap on narrow phones.

---

## 5. Client — Assistance — `src/features/client/AssistancePage.tsx`
Role: Client · Route: `#/assistance` (new request) and `#/assistance/REQ-xxxx` (detail)

```
┌ header: EYEBROW "Support" · H1 "Technical assistance" · lead       [+ Report a problem]* ┐
├ grid lg:[minmax(0,22rem) | 1fr], gap-5, items-start ─────────────────────────────────────┤
│ LEFT card "My requests" (lg:sticky top-24) │ RIGHT (shown first on mobile)              │
│ header: title · "1 open · 2 total"         │ A) NEW REQUEST card                          │
│ list max-h-[36rem] overflow-y-auto p-2:    │   EYEBROW "New request" · title · lead       │
│  row: glyph size-9 · category · 1-line     │   category tiles grid-cols-2 sm:3, min-h-20  │
│  description · status badge · REQ · date   │    (radio group, icon + label)               │
│  • dot = STEG left a note                  │   safety alert (only for Safety hazard)      │
│  selected = primary-soft bg + border       │   urgency Segmented (Can wait|Normal|Urgent) │
│                                            │   Description TextArea rows=5 (0/1000)       │
│                                            │   footer border-t: hint · [Send report]      │
│                                            │ B) REQUEST DETAIL card                       │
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
│ 01 Overview  (active)  ││ 01 OVERVIEW card grid sm:[1.4fr|1fr|1fr] with hairline dividers  │
│ 02 Consumption evol.   ││    total 344 kWh (text-[3.25rem]) + change badge + previous value │
│ 03 Understanding pat.  ││    daily average · evening share                                  │
│ 04 Energy tips         ││ 02 EVOLUTION card: 6-month area chart h-64 (report month ringed), │
│ 05 Next month          ││    dl 3 cols: highest · lowest · six-month average                │
│ (mobile: horizontal    ││ 03 PATTERNS grid md:2: busiest day card · evening window card     │
│  scroll chips)         ││    (amber/grey split bar h-3), full-width neighbours card          │
│                        ││    (two bars, [Estimated])                                         │
│                        ││ 04 TIPS: list of cards [illustration 4.5rem | text]:              │
│                        ││    "Tip n of N" · title · body · 2 boxes: WHY IT MATTERS | TRY THIS│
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
Role: Shift Supervisor (Amine Ben Salem) · Nav: Grid Map · Capacity · Incidents · Test & Simulation

### 7.1 Grid Map — `src/features/supervisor/grid/GridPage.tsx` (+ GraphCanvas, GridPanels, HouseDrawer, NodeHoverCard, GridSearch)
Route: `#/grid/{nodeId?}`
```
┌ PageHeader: H1 "Grid map" + description                         [🔍 search, combobox] ┐
├ GridStatsBar card: grid 2 / sm:3 / lg:5 cols — homes · load now (kW · %) · solar now ·    ┤
│   exporting · open incidents                                                   [Measured]│
├ grid lg:[1fr | 17rem], gap-4 ────────────────────────────────────────────────────────────┤
│ card: breadcrumbs (Tunisia › Ariana › …) [Map|List] │ card "Node states" legend:        │
│  GraphCanvas SVG, radial layout (stacked on mobile): │  6 rows: icon disc · label · hint │
│   centre node + children rings (state donut arcs,    │  · count (numeric)                │
│   icon, name, home count); pan/zoom                  │                                   │
│   HUD top-right (surface-glass): + − ⤢               │                                   │
│   NodeHoverCard (surface-glass, w-64) on hover       │                                   │
│  help text (desktop: click/drag/scroll; mobile: tap) │                                   │
└──────────────────────────────────────────────────────┴───────────────────────────────────┘
HouseDrawer: right slide-over (Drawer): state badge, meter ID, last reading time, active power, voltage, export now,
  today's energy, imported reading, honesty note; linked incident → [Open incident] (primary, full width)
```
- Clicking a node drills down. Clicking a house opens the drawer. The list view is a table of nodes.
- The search popover is a `card` listbox (`max-h-80`).
- Cramped: the legend hints truncate ("Urgent, confirmed by a sup…").

### 7.2 Capacity — `src/features/supervisor/CapacityPage.tsx`
Route: `#/capacity`
```
┌ PageHeader + card with [scope Select] and [24h|7d|30d|1y|10y] Segmented ┐
├ KPI grid 1 / sm:2 / lg:4: peak load · average load · green peak · max exporting ┤
├ card "Global capacity & green energy": chart h-80, 100% limit line,     ┤
│  load vs solar areas, provenance badge; legend row h-10                 │
└──────────────────────────────────────────────────────────────────────────┘
```

### 7.3 Incidents queue — `src/features/supervisor/IncidentsPage.tsx`
Route: `#/incidents`
```
┌ PageHeader "Incidents & client requests"                                                ┐
├ 4 count tiles grid-cols-2 lg:4: awaiting decision · active · critical & active · open    ┤
│   client requests (big tone-coloured numbers)                                            │
├ card p-0: [Active|Awaiting|Closed|All]  priority chips (Low/Med/High/Critical)   [search] ┤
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
┌ header card: badges · H1 title · INC · ⌖ house/place · detected time · [View on grid map] ┐
├ amber notice: the AI assessment is a simulated suggestion ─────────────────────────────────┤
├ grid lg:[1fr | 22rem], gap-5 ──────────────────────────────────────────────────────────────┤
│ card "AI assessment" [AI-generated]           │ (sticky column)                            │
│  [auto|1fr]: confidence gauge 78% · summary   │ card "Supervisor decision": 3 action tiles │
│  "Why the AI flagged this": 3 factors with    │  h-12+ (Approve · Dispatch inspection ·    │
│   influence bars                              │  Reject/Override); comment TextArea, flag  │
│  AI recommendation box                        │  Switch, [Cancel] [Confirm]                │
│ card "Similar past cases" grid sm:3 (mini     │ card "Client request" (when linked):       │
│  cards with % similar)                        │  category · REQ · client urgency · quote;  │
│ card "Decision history" (timeline)            │  note TextArea; [Dispatch] [Resolve]       │
│                                               │ card "Decision history"                    │
└───────────────────────────────────────────────┴────────────────────────────────────────────┘
```
- There is no raw SHAP JSON and no physics or evidence card.
- Every decision writes an audit entry and updates the Client view immediately.

### 7.5 Test & Simulation — `src/features/simulation/SimulationPage.tsx` (shared with Admin)
Route: `#/simulation`
```
┌ PageHeader + [Simulated] notice alert ──────────────────────────────────────────────┐
├ grid xl:[3fr | 2fr], gap-5 ──────────────────────────────────────────────────────────┤
│ CsvImportCard: [⬇ Template]; file input (.csv); validation │ ScenarioCard: scenario    │
│  preview table (line · meter · house · …, numeric cols);   │  Select, details dl       │
│  accepted/rejected counts; [Discard] [⬆ Import]            │  sm:2, [⚡ Trigger] danger │
└────────────────────────────────────────────────────────────┴───────────────────────────┘
```
- Cramped: the preview table scrolls horizontally inside its card on small screens.

---

## 8. System Administrator (visual harmonization only; layout unchanged)
Role: System Administrator (Sarra Mansouri) · Nav: AI Pipeline · Monitoring · Audit Logs · Test & Simulation

### 8.1 AI Pipeline — `src/features/admin/PipelinePage.tsx`
Route: `#/pipeline/{incidentId?}`
```
┌ PageHeader ─────────────────────────────────────────────────────────────────────────┐
├ grid lg:[20rem | 1fr], gap-5 ─────────────────────────────────────────────────────────┤
│ card "Incidents" (list h-[32rem],  │ card: selected incident run                       │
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
├ 5 service cards grid 1 / sm:2 / xl:3, gap-4 (tone left border):                       ┤
│   icon tile size-10 · service name · role · Health badge                              │
│   dl grid-cols-2: p95 latency · uptime                                                 │
└────────────────────────────────────────────────────────────────────────────────────────┘
```
- There is no User Management, Running Cost or F1/benchmark card.

### 8.3 Audit Logs — `src/features/admin/AuditPage.tsx`
Route: `#/audit`
```
┌ PageHeader ─────────────────────────────────────────────────────────────────────────┐
├ card p-0: [🔍 search] [All roles|Client|Shift Supervisor|System Administrator] [All actions ▾]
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
