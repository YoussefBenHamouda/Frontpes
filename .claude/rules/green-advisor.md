---
paths:
  - "src/features/client/GreenAdvisorPage.tsx"
  - "src/features/client/house/IsoHouse.tsx"
  - "src/services/mockAdapter.ts"
---

# Green Advisor

- All solar and battery maths lives in `solarEstimate()` in `mockAdapter.ts`, reached through `getDataService().estimateSolar()`. Do not duplicate or approximate it in JSX; the page only formats results.
- Input limits and options come from `src/types/index.ts` (`PANEL_COUNT_RANGE`, `PANEL_COUNT_PRESETS`, `PANEL_WATTAGES`, `ROOF_ORIENTATIONS`, `BATTERY_SIZE_RANGE_KWH`). Presets are shortcuts, never limits.
- "Your home today" is badged by `ProvenanceBadge` (Measured only with a real API, Simulated with the mock adapter); everything from the estimate is Estimated, and the animated flows are Simulated. Keep the badges and the assumptions list truthful; when the model has a limit, explain it there instead of hiding or capping the number.
- No tariffs, prices, savings, subsidies or payback in the Advisor until the open items in `STEG_OPEN_ITEMS` (`src/services/mock/stegTariff.ts`) are confirmed from official STEG/ANME sources.
- `IsoHouse` mirrors the current configuration: panel count and wattage on the roof, battery modules sized to kWh, flow widths from the estimate, Midday and Evening scenes. `ClientHome` also renders `IsoHouse` (flows only), so keep that usage working.
