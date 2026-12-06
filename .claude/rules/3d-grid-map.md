---
paths:
  - "src/features/supervisor/map/**"
  - "src/features/supervisor/grid/**"
---

# 3D Grid Map (Three.js)

- Engine: a custom, isolated `three` scene of Tunisia only. No basemap, no world tiles, no neighbouring countries, no keyed providers, and no other map or 3D library (MapLibre is legacy and is removed in Stage 2).
- `three` is loaded only by the Grid Map page, through a lazy `import()` and its own chunk in `vite.config.ts`. It is never part of the main bundle.
- Geometry: Tunisia's 24 governorates only, with simplified vertices so the map holds 60 fps on mid-range laptops. Use `mapGeo.ts` exports and do not read `src/data/*.geojson` unless you are editing geometry.
- Data: positions, substations, feeders and street blocks come from the grid snapshot (`node.geo`, `node.block`) through `getDataService()`. Never hardcode places or coordinates in components. Hubs are `approximate` and lots are `illustrative`, so label them that way and never present them as real street geometry.
- Colours: WebGL cannot read CSS, so read the `--st-*` and `--map-*` tokens with `getComputedStyle(document.documentElement)` and re-read them on theme change. Never hardcode colours.
- Cleanup on unmount: dispose every geometry, material, texture and render target, call `renderer.dispose()`, cancel animation frames, and remove listeners and ResizeObservers.
- Layout: full-bleed viewport, with no outer card wrapper or framed box around the canvas.
- Keep semantic zoom (country → governorate → neighbourhood → house), the breadcrumb, `NodeHoverCard`, house click → `HouseDrawer`, Esc to go up, the list view and `prefers-reduced-motion` working together.
