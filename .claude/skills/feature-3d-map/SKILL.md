---
name: feature-3d-map
description: Add or change a feature of the Supervisor 3D Grid Map (MapLibre) in src/features/supervisor/map and grid.
disable-model-invocation: true
---

# /feature-3d-map — $ARGUMENTS

1. Ask `repo-explorer` for the relevant exports in `src/features/supervisor/map/` (`TunisiaGridMap.tsx`, `mapGeo.ts`, `mapTheme.ts`) and `src/features/supervisor/grid/`, and for which `dataService` methods feed them. Do not open the GeoJSON.
2. Plan: data needed (existing snapshot fields, or a new `IDataService` method implemented in both adapters), new or changed layers, HUD or label changes, i18n keys, tokens.
3. Implement. New colours become `--map-*` or `--st-*` tokens in `src/index.css` (Light and Dark) and are read through `readMapPalette()`.
4. Verify in the browser at each zoom level (national, governorate and neighbourhood, street): drill down by click and wheel, zoom back out, breadcrumb, hover card, house → drawer, Esc, list view, theme switch while the map is open, 390px phone, no console errors.
5. Confirm the attribution and the illustrative-layout note are still visible.
6. Update `UI_SNAPSHOT.md` §7.1 and `PROJECT_STATUS.md`; run `npm run typecheck && npm run build` once.
