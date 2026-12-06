# Verification

How this project is verified. The old v1 report (stand-in toolchain, 63 files, SVG graph layouts)
described a build that no longer exists and was removed; the current gates are all automated and
run by `.github/workflows/ci.yml` on every push and pull request. State and contracts:
[PROJECT_STATUS.md](PROJECT_STATUS.md). Setup: [README.md](README.md).

## Pipeline (same order locally and in CI)

```bash
node scripts/verify-geo.mjs      # 24 governorates + 7 dispatch regions: valid geometry
npm run typecheck                # tsc --noEmit on app, node and e2e configs (strict, no any)
npm run test:run                 # Vitest (jsdom), src/__tests__/
npm run build                    # typecheck + vite build
npx playwright install --with-deps chromium   # CI; locally: npx playwright install chromium
npm run test:e2e                 # Playwright on `vite preview` (needs dist/ from the build)
```

## What each gate guards

| Gate | Guards |
|---|---|
| `verify-geo` | Map geometry integrity |
| `typecheck` | Type safety; missing FR keys (`fr` is `Record<TranslationKey, string>`) |
| `test:run` | `router.test.ts` (malformed-hash fallback), `incidents.test.ts` (one "active" definition, lifecycle, provenance honesty), `i18n.test.ts` (every `ar` key present, placeholders match), `energyModel.test.ts` (solar model, STEG tariff constants) |
| `test:e2e` | `e2e/smoke.spec.ts`: every permitted route per role loads with no console error or page error; role guards (Client `#/pipeline` → `#/home`, Supervisor `#/simulation` → `#/grid`); `#/%E0%A4%A` recovers; live loop client report → supervisor dispatch and resolve with a note → client sees status and note; map HUD active-incident count equals the Incidents page count |

Playwright runs Chromium with SwiftShader flags (`--use-gl=swiftshader --enable-unsafe-swiftshader
--ignore-gpu-blocklist`) so the Three.js map renders without a GPU. Only console `error` and
`pageerror` fail a test.

## Manual checks (not automated)

- Visual review at 1440x900 and 390x844, Light and Dark, EN/FR/AR (RTL).
- Arabic text is a draft and needs native review (`src/i18n/GLOSSARY_AR.md`).
- STEG/ANME economics (prices, savings, payback) are intentionally absent until the open items in
  `STEG_OPEN_ITEMS` (`src/services/mock/stegTariff.ts`) are confirmed from official sources.

## Not verified here

CI results on GitHub can only be confirmed after a push; run the pipeline above locally for the same checks.
