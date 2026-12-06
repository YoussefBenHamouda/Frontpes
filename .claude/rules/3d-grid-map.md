---
paths:
  - "src/features/supervisor/map/**"
  - "src/features/supervisor/grid/**"
---

# 3D Grid Map (MapLibre)

- WebGL layers cannot read CSS: resolve colours at runtime through `readMapPalette()` in `mapTheme.ts` (`getComputedStyle(document.documentElement)` over the `--st-*` and `--map-*` tokens). Never hardcode colours in layer paint.
- On theme change the style is reloaded and the layers reinstalled on `style.load`; keep that path working. On unmount, remove the map, its listeners, markers, observers and animation frames.
- Keep the attribution "© OpenStreetMap contributors · geoBoundaries" visible. Governorate geometry is geoBoundaries ADM1; neighbourhood hubs are approximate; substations, feeders and house lots are an illustrative layout and must stay labelled as such. Never present them as real street geometry.
- Basemap is OpenFreeMap (no API key) with the offline fallback in `mapTheme.ts`; do not add keyed tile providers.
- Do not read `src/data/tunisiaGovernorates.geojson` unless you are editing geometry; use `mapGeo.ts` exports instead.
- `maplibre-gl` stays in its own lazy chunk (see `vite.config.ts`) and is loaded only by the Grid Map page. Do not add other map or 3D libraries.
- Keep the semantic zoom levels, breadcrumb, hover card (`NodeHoverCard`), house click → `HouseDrawer`, Esc to go up, and the list view working together.
