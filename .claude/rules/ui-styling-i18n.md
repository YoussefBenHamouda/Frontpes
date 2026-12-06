---
paths:
  - "src/index.css"
  - "src/components/ui/**"
  - "src/components/charts/**"
  - "src/components/shell/**"
  - "src/features/**/*.tsx"
  - "src/i18n/**"
---

# UI, styling and i18n

- Tailwind v4 only: colours, fonts and breakpoints are `@theme` tokens in `src/index.css` (the default palette is removed with `--color-*: initial`). Add a token there before using a new colour.
- Zero hex, rgb or hsl literals in `.tsx`/`.ts`. Status tones come from `src/components/ui/tones.ts`.
- Every new token gets a Light (`:root`) and Dark (`.dark`) value; check both themes.
- Reuse existing primitives (`components/ui/*` Button, Card, Badges, Form, Feedback, Overlays; `chartKit.tsx` for charts) before creating new ones.
- Anti-boxiness and natural layout: do not wrap every metric, chart or section in a bordered rectangular card, and never nest boxes inside boxes. Prefer open canvas layouts with generous whitespace, subtle tonal surface shifts and thin hairline dividers. Reserve a bordered `Card` for a self-contained, interactive unit.
- Node state is never shown by colour alone: pair it with an icon and a text label.
- Numbers (kW, kWh, %, counts, timestamps) use tabular numerals; motion respects `prefers-reduced-motion`; touch targets are at least 44px on mobile; no horizontal overflow at 390px.
- All UI strings go through `useT()` from `src/i18n/useT.ts`. Add each key to `en` and `fr` in `translations.ts` and to `src/i18n/ar.part*.ts` (`fr` is typed `Record<TranslationKey, string>`; `src/__tests__/i18n.test.ts` fails on a missing or placeholder-mismatched `ar` key). Use logical (RTL-safe) utilities. No inline strings and no local translation helpers.
- Remove keys that are no longer used.
