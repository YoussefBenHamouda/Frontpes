---
name: feature-solar
description: Add or change a feature of the Client Green Advisor (estimate model, controls, IsoHouse sync).
disable-model-invocation: true
---

# /feature-solar — $ARGUMENTS

1. Locate the pieces: `solarEstimate()` and `estimateSolar` in `src/services/mockAdapter.ts`, `SolarAdvisorInput` / `SolarAdvisorEstimate` and advisor constants in `src/types/index.ts`, `GreenAdvisorPage.tsx`, `house/IsoHouse.tsx`.
2. Plan: input or output fields to add (types first), model change, UI control, IsoHouse change, new assumptions text, i18n keys.
3. Change the model in `mockAdapter.ts` and the types; `futureApiAdapter.ts` needs no change unless `IDataService` changes.
4. Update the page and `IsoHouse`; keep the previous estimate on screen while a new one loads.
5. Sanity-check numbers at the extremes: 0 panels, maximum panels with no battery, maximum panels with a 30 kWh battery, each roof orientation, Midday and Evening. If a result looks too good, document the limit in the assumptions list.
6. Check `ClientHome` still renders its house.
7. Verify Light/Dark, EN/FR, 390px; update `UI_SNAPSHOT.md` §4 and `PROJECT_STATUS.md`; run `npm run typecheck && npm run build` once.
