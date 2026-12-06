/**
 * Supervisor grid map: a tilted 3D WebGL map of Tunisia with semantic zoom.
 * ---------------------------------------------------------------------------
 *   zoom < 8.5      National: 24 extruded governorates; the three monitored
 *                   ones rise in their state colour, the others stay low and
 *                   muted ("Not monitored in this demo", no figures).
 *   8.5 – 13.5      Governorate: neighbourhood hubs, substations and
 *                   animated feeders (approximate positions).
 *   ≥ 13.5          Street: extruded homes on an illustrative layout, rooftop
 *                   solar on prosumers, service drops and fault beacons.
 * Wheel/pinch zoom and clicks move between levels in both directions; the
 * breadcrumb follows the camera. Colours come from CSS tokens (mapTheme.ts).
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import maplibregl, { type ExpressionSpecification, type GeoJSONSource, type LngLatBoundsLike, type Map as MapLibreMap, type MapGeoJSONFeature } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Box, Home, Minus, Plus, Square, Sun } from 'lucide-react';
import type { AreaNode, BreadcrumbItem, GridNode, GridSnapshot, NodeId } from '@/types';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { InlineAlert } from '@/components/ui/Feedback';
import { NODE_STATE_SPEC } from '@/components/ui/tones';
import { GridBreadcrumbs } from '../grid/GridPanels';
import { NodeHoverCard } from '../grid/NodeHoverCard';
import { GOVERNORATES, TUNISIA_BOUNDS, boundsAround, buildMapData, governorateAt, hubFor, levelForZoom, substationFor, type LngLat, type MapData, type MapLevel } from './mapGeo';
import { fallbackStyle, loadBasemap, prefersReducedMotion, readMapPalette, stateColor, type MapPalette } from './mapTheme';

const expr = (value: readonly unknown[]): ExpressionSpecification => value as unknown as ExpressionSpecification;
const zoomRamp = (...stops: readonly number[]): ExpressionSpecification => expr(['interpolate', ['linear'], ['zoom'], ...stops]);

const EASE = (t: number) => 1 - Math.pow(1 - t, 3);
const MAX_BOUNDS: LngLatBoundsLike = [
  [3.5, 28.5],
  [15.5, 39.5],
];
const ATTRIBUTION = '© OpenStreetMap contributors · geoBoundaries';
const SOURCES = ['em-gov', 'em-arcs', 'em-stations', 'em-feeders', 'em-hubs', 'em-drops', 'em-houses', 'em-roofs', 'em-beacons'] as const;
type SourceId = (typeof SOURCES)[number];

/** Dash phases for flowing energy lines (classic "ant path" sequence). */
const DASHES: readonly (readonly number[])[] = [
  [0, 4, 3],
  [0.5, 4, 2.5],
  [1, 4, 2],
  [1.5, 4, 1.5],
  [2, 4, 1],
  [2.5, 4, 0.5],
  [3, 4, 0],
  [0, 0.5, 3, 3.5],
  [0, 1, 3, 3],
  [0, 1.5, 3, 2.5],
  [0, 2, 3, 2],
  [0, 2.5, 3, 1.5],
  [0, 3, 3, 1],
  [0, 3.5, 3, 0.5],
];

interface Hover {
  readonly kind: 'node' | 'dim';
  readonly nodeId: NodeId;
  readonly name: string;
  readonly x: number;
  readonly y: number;
}

interface TunisiaGridMapProps {
  readonly snapshot: GridSnapshot;
  readonly focus: AreaNode;
  readonly path: readonly BreadcrumbItem[];
  readonly selectedHouseId: NodeId | null;
  readonly onFocus: (nodeId: NodeId) => void;
  readonly onOpenHouse: (nodeId: NodeId) => void;
  readonly viewSwitch: ReactNode;
  readonly hoverEnabled: boolean;
}

/* ---------------------------------------------------------------- Layers */
function sourceData(data: MapData, snapshot: GridSnapshot, id: SourceId): GeoJSON.FeatureCollection {
  switch (id) {
    case 'em-gov':
      return data.governorates;
    case 'em-arcs':
      return data.arcs;
    case 'em-stations':
      return {
        type: 'FeatureCollection',
        features: data.places
          .filter((place) => place.kind === 'region')
          .map((place) => ({ type: 'Feature', properties: { nodeId: place.nodeId, state: snapshot.nodes[place.nodeId]?.state ?? 'normal' }, geometry: { type: 'Point', coordinates: [...place.lngLat] } })),
      };
    case 'em-feeders':
      return data.feeders;
    case 'em-hubs':
      return data.hubs;
    case 'em-drops':
      return data.drops;
    case 'em-houses':
      return data.houses;
    case 'em-roofs':
      return data.roofs;
    case 'em-beacons':
      return data.beacons;
  }
}

const ALERT_STATES = expr(['match', ['get', 'state'], ['normal', 'prosumer_exporting'], false, true]);

function installLayers(map: MapLibreMap, data: MapData, snapshot: GridSnapshot, palette: MapPalette) {
  // Basemap labels only from street-ish zooms: the national view stays clean.
  for (const layer of map.getStyle().layers) {
    if (layer.type === 'symbol') map.setLayerZoomRange(layer.id, 9, 24);
  }
  for (const id of SOURCES) {
    map.addSource(id, {
      type: 'geojson',
      data: sourceData(data, snapshot, id),
      ...(id === 'em-gov' ? { promoteId: 'iso', attribution: ATTRIBUTION } : id === 'em-houses' || id === 'em-hubs' ? { promoteId: 'nodeId' } : {}),
    });
  }
  const state = stateColor(palette, palette.glow);
  const hovered = (on: number, off: number) => expr(['case', ['boolean', ['feature-state', 'hover'], false], on, off]);

  // National: dim governorates (flat fill + low extrusion) and lit ones.
  map.addLayer({ id: 'em-gov-base', type: 'fill', source: 'em-gov', paint: { 'fill-color': palette.land, 'fill-opacity': zoomRamp(7, 1, 10, 0.35, 14, 0.12) } });
  map.addLayer({
    id: 'em-gov-dim',
    type: 'fill-extrusion',
    source: 'em-gov',
    filter: expr(['!', ['get', 'monitored']]),
    paint: {
      'fill-extrusion-color': expr(['case', ['boolean', ['feature-state', 'hover'], false], palette.dimEdge, palette.dim]),
      'fill-extrusion-height': zoomRamp(5, 7000, 8.5, 1500, 9.5, 0),
      'fill-extrusion-opacity': zoomRamp(7.6, 0.96, 9.2, 0),
      'fill-extrusion-vertical-gradient': true,
    },
  });
  map.addLayer({
    id: 'em-gov-lit',
    type: 'fill-extrusion',
    source: 'em-gov',
    filter: expr(['get', 'monitored']),
    paint: {
      'fill-extrusion-color': state,
      'fill-extrusion-height': expr(['interpolate', ['linear'], ['zoom'], 5, hovered(52000, 40000), 8.5, hovered(12000, 9000), 9.6, 0]),
      'fill-extrusion-opacity': zoomRamp(7.6, 0.97, 9.4, 0),
      'fill-extrusion-vertical-gradient': true,
    },
  });
  map.addLayer({ id: 'em-gov-edge', type: 'line', source: 'em-gov', paint: { 'line-color': palette.dimEdge, 'line-width': zoomRamp(5, 0.6, 10, 1.2), 'line-opacity': zoomRamp(5, 0.9, 12, 0.5) } });
  map.addLayer({
    id: 'em-gov-glow',
    type: 'line',
    source: 'em-gov',
    filter: expr(['get', 'monitored']),
    paint: { 'line-color': state, 'line-width': zoomRamp(5, 7, 10, 14), 'line-blur': zoomRamp(5, 6, 10, 12), 'line-opacity': zoomRamp(5, 0.55, 9, 0.35, 13, 0.12) },
  });
  map.addLayer({ id: 'em-gov-lit-edge', type: 'line', source: 'em-gov', filter: expr(['get', 'monitored']), paint: { 'line-color': state, 'line-width': zoomRamp(5, 1.4, 10, 2) } });

  // Inter-regional energy corridors (national level).
  map.addLayer({ id: 'em-arcs-glow', type: 'line', source: 'em-arcs', layout: { 'line-cap': 'round' }, paint: { 'line-color': palette.glow, 'line-width': 9, 'line-blur': 8, 'line-opacity': zoomRamp(5, 0.45, 8.2, 0) } });
  map.addLayer({ id: 'em-arcs', type: 'line', source: 'em-arcs', paint: { 'line-color': palette.glow, 'line-width': 2.4, 'line-opacity': zoomRamp(5, 0.95, 8.2, 0), 'line-dasharray': [0, 4, 3] } });

  // Governorate level: feeders, substations and neighbourhood hubs.
  map.addLayer({ id: 'em-feeders-glow', type: 'line', source: 'em-feeders', layout: { 'line-cap': 'round' }, paint: { 'line-color': state, 'line-width': 10, 'line-blur': 8, 'line-opacity': zoomRamp(7.6, 0, 9, 0.5, 14, 0.2) } });
  map.addLayer({ id: 'em-feeders', type: 'line', source: 'em-feeders', paint: { 'line-color': state, 'line-width': zoomRamp(8, 2.2, 13, 4), 'line-opacity': zoomRamp(7.6, 0, 9, 1, 15, 0.5), 'line-dasharray': [0, 4, 3] } });
  map.addLayer({ id: 'em-station-beacon', type: 'circle', source: 'em-stations', filter: ALERT_STATES, paint: { 'circle-color': state, 'circle-radius': 12, 'circle-opacity': 0.4, 'circle-blur': 0.4, 'circle-pitch-alignment': 'map' } });
  map.addLayer({
    id: 'em-stations',
    type: 'circle',
    source: 'em-stations',
    paint: { 'circle-color': palette.house, 'circle-radius': zoomRamp(5, 3.5, 10, 6), 'circle-stroke-color': state, 'circle-stroke-width': 2.5, 'circle-pitch-alignment': 'map' },
  });
  map.addLayer({ id: 'em-hub-halo', type: 'circle', source: 'em-hubs', paint: { 'circle-color': state, 'circle-radius': 18, 'circle-blur': 0.6, 'circle-opacity': zoomRamp(7.8, 0, 9, 0.35, 15, 0.15), 'circle-pitch-alignment': 'map' } });
  map.addLayer({
    id: 'em-hubs',
    type: 'circle',
    source: 'em-hubs',
    paint: {
      'circle-color': state,
      'circle-radius': expr(['interpolate', ['linear'], ['zoom'], 8, hovered(7, 5), 13, hovered(12, 9), 16, hovered(14, 11)]),
      'circle-stroke-color': palette.house,
      'circle-stroke-width': 2.5,
      'circle-opacity': zoomRamp(7.8, 0, 8.8, 1),
      'circle-stroke-opacity': zoomRamp(7.8, 0, 8.8, 1),
      'circle-pitch-alignment': 'map',
    },
  });

  // Street level: service drops, homes, rooftop solar, beacons.
  map.addLayer({ id: 'em-drops', type: 'line', source: 'em-drops', layout: { 'line-join': 'round' }, paint: { 'line-color': state, 'line-width': zoomRamp(13, 1, 17, 2.6), 'line-opacity': zoomRamp(12.6, 0, 13.6, 0.9), 'line-dasharray': [0, 4, 3] } });
  map.addLayer({
    id: 'em-houses',
    type: 'fill-extrusion',
    source: 'em-houses',
    paint: {
      'fill-extrusion-color': expr(['case', ['boolean', ['feature-state', 'selected'], false], palette.glow, ['==', ['get', 'state'], 'normal'], palette.house, state]),
      'fill-extrusion-height': expr(['case', ['boolean', ['feature-state', 'selected'], false], 12, ['boolean', ['feature-state', 'hover'], false], 10.5, 8]),
      'fill-extrusion-opacity': zoomRamp(12.8, 0, 13.6, 0.96),
      'fill-extrusion-vertical-gradient': true,
    },
  });
  map.addLayer({ id: 'em-roofs', type: 'fill-extrusion', source: 'em-roofs', paint: { 'fill-extrusion-color': palette.solar, 'fill-extrusion-base': 8.2, 'fill-extrusion-height': 9, 'fill-extrusion-opacity': zoomRamp(12.8, 0, 13.6, 1) } });
  map.addLayer({ id: 'em-beacons', type: 'circle', source: 'em-beacons', paint: { 'circle-color': state, 'circle-radius': 14, 'circle-blur': 0.35, 'circle-opacity': 0, 'circle-pitch-alignment': 'map' } });

  map.setSky({
    'sky-color': palette.sky,
    'horizon-color': palette.horizon,
    'fog-color': palette.fog,
    'sky-horizon-blend': 0.6,
    'horizon-fog-blend': 0.75,
    'fog-ground-blend': 0.4,
    'atmosphere-blend': zoomRamp(5, 1, 12, 0.5, 16, 0.2),
  });
  map.setLight({ anchor: 'map', position: [1.4, 200, 40], intensity: palette.dark ? 0.35 : 0.5 });
}

/* ---------------------------------------------------------------- Camera */
type Target = { readonly bounds: readonly [LngLat, LngLat]; readonly pitch: number; readonly bearing: number; readonly maxZoom: number };

function targetFor(snapshot: GridSnapshot, data: MapData, nodeId: NodeId): Target {
  const node = snapshot.nodes[nodeId];
  if (node !== undefined && node.level === 'region') {
    const points: LngLat[] = [];
    const station = substationFor(node.id);
    if (station !== undefined) points.push(station);
    for (const hoodId of node.childIds) {
      const hub = hubFor(hoodId);
      if (hub !== undefined) points.push(hub);
    }
    const bounds = boundsAround(points, 2200);
    if (bounds !== undefined) return { bounds, pitch: 54, bearing: -14, maxZoom: 12.4 };
  }
  if (node !== undefined && node.level === 'neighborhood') {
    const points = data.places.filter((place) => place.nodeId === node.id || (place.kind === 'house' && snapshot.nodes[place.nodeId]?.parentId === node.id)).map((place) => place.lngLat);
    const bounds = boundsAround(points, 45);
    if (bounds !== undefined) return { bounds, pitch: 60, bearing: -22, maxZoom: 17.6 };
  }
  return { bounds: TUNISIA_BOUNDS, pitch: 48, bearing: -8, maxZoom: 7.2 };
}

/** National framing: fit the country flat, then tilt and lean a little north where the grid is. */
function countryCamera(map: MapLibreMap) {
  const flat = map.cameraForBounds([TUNISIA_BOUNDS[0], TUNISIA_BOUNDS[1]] as LngLatBoundsLike, { padding: 24 });
  // Phones: keep the country left of centre so the seaward pills stay on screen.
  const narrow = map.getContainer().clientWidth < 640;
  return { center: (narrow ? [11.15, 34.35] : [9.45, 34.05]) as [number, number], zoom: (flat?.zoom ?? 5.6) + (narrow ? 0.3 : 0.55), pitch: 48, bearing: -8 };
}

function flyTo(map: MapLibreMap, target: Target, focusTarget: NodeId) {
  if (target.bounds === TUNISIA_BOUNDS) {
    const options = countryCamera(map);
    if (prefersReducedMotion()) map.jumpTo(options, { focusTarget });
    else map.flyTo({ ...options, duration: 1600, curve: 1.35, easing: EASE, essential: true }, { focusTarget });
    return;
  }
  const camera = map.cameraForBounds([target.bounds[0], target.bounds[1]] as LngLatBoundsLike, { padding: 56, maxZoom: target.maxZoom, bearing: target.bearing, pitch: target.pitch });
  if (camera === undefined) return;
  const options = { ...camera, bearing: target.bearing, pitch: target.pitch };
  if (prefersReducedMotion()) map.jumpTo(options, { focusTarget });
  else map.flyTo({ ...options, duration: 1600, curve: 1.35, easing: EASE, essential: true }, { focusTarget });
}

/** The area the camera is looking at, for the breadcrumb. */
function focusFromCamera(map: MapLibreMap, snapshot: GridSnapshot): NodeId {
  const level = levelForZoom(map.getZoom());
  if (level === 'country') return snapshot.rootId;
  const center = map.getCenter();
  const at: LngLat = [center.lng, center.lat];
  const region = governorateAt(at)?.nodeId ?? null;
  let regionId = region !== null && snapshot.nodes[region] !== undefined ? region : null;
  if (level === 'region') return regionId ?? snapshot.rootId;
  let best: { id: NodeId; d: number } | null = null;
  for (const node of Object.values(snapshot.nodes)) {
    if (node.level !== 'neighborhood') continue;
    const hub = hubFor(node.id);
    if (hub === undefined) continue;
    const d = Math.hypot((hub[0] - at[0]) * Math.cos((at[1] * Math.PI) / 180), hub[1] - at[1]);
    if (best === null || d < best.d) best = { id: node.id, d };
  }
  if (best !== null && best.d < 0.025) return best.id;
  if (regionId === null && best !== null && best.d < 0.12) regionId = snapshot.nodes[best.id]?.parentId ?? null;
  return regionId ?? snapshot.rootId;
}

/* --------------------------------------------------------------- Labels */
/** National pills sit off the crowded Tunis area, towards the sea. */
const PILL_CALLOUT: Readonly<Record<string, { readonly anchor: 'bottom-left' | 'top-left' | 'left'; readonly offset: [number, number] }>> = {
  'gov-TN-12': { anchor: 'bottom-left', offset: [22, -30] },
  'gov-TN-11': { anchor: 'left', offset: [46, -2] },
  'gov-TN-51': { anchor: 'top-left', offset: [34, 24] },
};
/** Small governorates beside the monitored ones: named on hover, not as a label. */
const MINOR_LABELS: ReadonlySet<string> = new Set(['TN-13', 'TN-14']);

interface Label {
  readonly id: string;
  readonly kind: 'gov' | 'region' | 'hub' | 'house';
  readonly nodeId: NodeId | null;
  readonly govKey: (typeof GOVERNORATES)[number]['key'] | null;
  readonly lngLat: LngLat;
  readonly minor: boolean;
}

function useLabels(data: MapData): readonly Label[] {
  return useMemo(() => {
    const labels: Label[] = GOVERNORATES.map((shape) => ({ id: `gov-${shape.iso}`, kind: 'gov', nodeId: shape.nodeId, govKey: shape.key, lngLat: shape.label, minor: MINOR_LABELS.has(shape.iso) }));
    for (const place of data.places) {
      if (place.kind === 'region') continue;
      labels.push({ id: `${place.kind}-${place.nodeId}`, kind: place.kind === 'house' ? 'house' : 'hub', nodeId: place.nodeId, govKey: null, lngLat: place.lngLat, minor: false });
    }
    return labels;
  }, [data]);
}

function LabelContent({ label, node, onActivate }: { readonly label: Label; readonly node: GridNode | undefined; readonly onActivate: (nodeId: NodeId) => void }) {
  const { t, place } = useT();
  if (label.kind === 'gov' && (node === undefined || node.level === 'house')) {
    return (
      <span className="map-label-dim" aria-hidden="true">
        {label.govKey === null ? '' : t(label.govKey)}
      </span>
    );
  }
  if (node === undefined) return null;
  const Icon = NODE_STATE_SPEC[node.state].icon;
  const stateLabel = t(`nodeState.${node.state}`);
  if (node.level === 'house') {
    return (
      <button type="button" data-tone={node.state} className="map-house-pin focus-ring" aria-label={t('grid.nodeAriaHouse', { name: place(node.name), state: stateLabel })} onClick={() => onActivate(node.id)}>
        <Icon aria-hidden="true" className="size-3.5" strokeWidth={2.25} />
      </button>
    );
  }
  const name = label.govKey === null ? node.name : t(label.govKey);
  return (
    <button
      type="button"
      data-tone={node.state}
      className={cn('map-pill focus-ring', label.kind === 'gov' && 'map-pill-gov')}
      aria-label={t('grid.nodeAriaArea', { name, state: stateLabel, count: node.houseCount })}
      onClick={() => onActivate(node.id)}
    >
      <span className="map-pill-icon">
        <Icon aria-hidden="true" className="size-3" strokeWidth={2.5} />
      </span>
      <span className="map-pill-name">{name}</span>
      <span className="map-pill-state">{stateLabel}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ Map */
export function TunisiaGridMap({ snapshot, focus, path, selectedHouseId, onFocus, onOpenHouse, viewSwitch, hoverEnabled }: TunisiaGridMapProps) {
  const { t, language } = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const data = useMemo(() => buildMapData(snapshot), [snapshot]);
  const labels = useLabels(data);
  const latest = useRef({ data, snapshot, onFocus, onOpenHouse });
  latest.current = { data, snapshot, onFocus, onOpenHouse };
  const focusRef = useRef<NodeId>(focus.id);
  const hoverRef = useRef<{ source: SourceId; id: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [offline, setOffline] = useState(false);
  const [level, setLevel] = useState<MapLevel>('country');
  const [tilted, setTilted] = useState(true);
  const [hover, setHover] = useState<Hover | null>(null);
  const [anchors, setAnchors] = useState<ReadonlyMap<string, HTMLElement>>(new Map());

  // Create the map once.
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    let palette = readMapPalette();
    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container,
        style: fallbackStyle(palette),
        bounds: [TUNISIA_BOUNDS[0], TUNISIA_BOUNDS[1]] as LngLatBoundsLike,
        fitBoundsOptions: { padding: 24, pitch: 48, bearing: -8 },
        pitch: 48,
        bearing: -8,
        maxPitch: 70,
        minZoom: 4.6,
        maxZoom: 18,
        maxBounds: MAX_BOUNDS,
        attributionControl: { compact: false },
        canvasContextAttributes: { antialias: true },
        fadeDuration: 0,
      });
    } catch {
      setFailed(true);
      return;
    }
    mapRef.current = map;
    map.jumpTo(countryCamera(map));
    map.keyboard.disableRotation();

    const onStyle = () => {
      const { data: current, snapshot: snap } = latest.current;
      installLayers(map, current, snap, palette);
      setReady(true);
    };
    map.on('style.load', onStyle);

    let disposed = false;
    const applyTheme = async () => {
      palette = readMapPalette();
      const basemap = await loadBasemap(palette.dark);
      if (disposed) return;
      setOffline(basemap === null);
      map.setStyle(basemap ?? fallbackStyle(palette), { diff: false });
    };
    void applyTheme();
    const observer = new MutationObserver(() => {
      const dark = document.documentElement.classList.contains('dark');
      if (dark !== palette.dark) void applyTheme();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    const onMove = () => setLevel(levelForZoom(map.getZoom()));
    const onMoveEnd = (event: { focusTarget?: NodeId }) => {
      onMove();
      setTilted(map.getPitch() > 5);
      const { snapshot: snap, onFocus: emit } = latest.current;
      const next = event.focusTarget ?? focusFromCamera(map, snap);
      if (next !== focusRef.current) {
        focusRef.current = next;
        emit(next);
      }
    };
    map.on('zoom', onMove);
    map.on('moveend', onMoveEnd);

    // Flowing lines and pulsing beacons (skipped for reduced motion).
    let frame = 0;
    let last = 0;
    let dash = 0;
    const animate = (now: number) => {
      frame = requestAnimationFrame(animate);
      if (now - last < 70 || !map.isStyleLoaded() || map.getLayer('em-beacons') === undefined) return;
      last = now;
      dash = (dash + 1) % DASHES.length;
      const pattern = [...(DASHES[dash] ?? [0, 4, 3])];
      const zoom = map.getZoom();
      const lvl = levelForZoom(zoom);
      if (lvl === 'country') map.setPaintProperty('em-arcs', 'line-dasharray', pattern);
      else map.setPaintProperty('em-feeders', 'line-dasharray', pattern);
      if (lvl === 'neighborhood') map.setPaintProperty('em-drops', 'line-dasharray', pattern);
      const phase = (now % 1600) / 1600;
      if (lvl === 'neighborhood') {
        map.setPaintProperty('em-beacons', 'circle-radius', 8 + phase * 26);
        map.setPaintProperty('em-beacons', 'circle-opacity', 0.55 * (1 - phase));
      } else {
        map.setPaintProperty('em-station-beacon', 'circle-radius', 8 + phase * 22);
        map.setPaintProperty('em-station-beacon', 'circle-opacity', 0.5 * (1 - phase));
      }
    };
    if (!prefersReducedMotion()) frame = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Live data refresh.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !ready) return;
    for (const id of SOURCES) {
      const source = map.getSource<GeoJSONSource>(id);
      source?.setData(sourceData(data, snapshot, id));
    }
  }, [data, snapshot, ready]);

  // Breadcrumb / search → camera.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !ready || focus.id === focusRef.current) return;
    focusRef.current = focus.id;
    flyTo(map, targetFor(snapshot, data, focus.id), focus.id);
  }, [focus.id, ready, snapshot, data]);

  // Selected house glow.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !ready || map.getSource('em-houses') === undefined) return;
    map.removeFeatureState({ source: 'em-houses' });
    if (selectedHouseId !== null) map.setFeatureState({ source: 'em-houses', id: selectedHouseId }, { selected: true });
  }, [selectedHouseId, ready]);

  // Pointer: hover card, cursor, feature lift; click to go closer.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !ready) return;
    const layersFor = (lvl: MapLevel) => (lvl === 'country' ? ['em-gov-lit', 'em-gov-dim'] : lvl === 'region' ? ['em-hubs'] : ['em-houses', 'em-hubs']);
    const pick = (point: maplibregl.PointLike): MapGeoJSONFeature | undefined => {
      const layers = layersFor(levelForZoom(map.getZoom())).filter((id) => map.getLayer(id) !== undefined);
      return map.queryRenderedFeatures(point, { layers })[0];
    };
    const setLift = (next: { source: SourceId; id: string } | null) => {
      const prev = hoverRef.current;
      if (prev !== null && (next === null || prev.id !== next.id)) map.setFeatureState({ source: prev.source, id: prev.id }, { hover: false });
      if (next !== null) map.setFeatureState({ source: next.source, id: next.id }, { hover: true });
      hoverRef.current = next;
    };
    const onMove = (event: maplibregl.MapMouseEvent) => {
      const feature = pick(event.point);
      const props = feature?.properties;
      if (feature === undefined || props === undefined) {
        setLift(null);
        setHover(null);
        map.getCanvas().style.cursor = '';
        return;
      }
      const sourceId = feature.source as SourceId;
      const iso = typeof props.iso === 'string' ? props.iso : null;
      const nodeId = typeof props.nodeId === 'string' && props.nodeId !== '' ? props.nodeId : null;
      setLift({ source: sourceId, id: sourceId === 'em-gov' ? (iso ?? '') : (nodeId ?? '') });
      map.getCanvas().style.cursor = nodeId === null ? '' : 'pointer';
      if (!hoverEnabled) return;
      const govKey = iso === null ? null : (GOVERNORATES.find((shape) => shape.iso === iso)?.key ?? null);
      setHover(nodeId === null ? { kind: 'dim', nodeId: iso ?? '', name: govKey === null ? '' : t(govKey), x: event.point.x, y: event.point.y } : { kind: 'node', nodeId, name: govKey === null ? '' : t(govKey), x: event.point.x, y: event.point.y });
    };
    const onLeave = () => {
      setLift(null);
      setHover(null);
    };
    const onClick = (event: maplibregl.MapMouseEvent) => {
      const props = pick(event.point)?.properties;
      const nodeId = props !== undefined && typeof props.nodeId === 'string' && props.nodeId !== '' ? props.nodeId : null;
      if (nodeId === null) return;
      const node = latest.current.snapshot.nodes[nodeId];
      if (node === undefined) return;
      if (node.level === 'house') latest.current.onOpenHouse(node.id);
      else latest.current.onFocus(node.id);
    };
    map.on('mousemove', onMove);
    map.on('mouseout', onLeave);
    map.on('click', onClick);
    return () => {
      map.off('mousemove', onMove);
      map.off('mouseout', onLeave);
      map.off('click', onClick);
    };
  }, [ready, hoverEnabled, t]);

  // HTML labels (React portals inside MapLibre markers).
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !ready) return;
    const markers: maplibregl.Marker[] = [];
    const next = new Map<string, HTMLElement>();
    for (const label of labels) {
      const element = document.createElement('div');
      const lit = label.kind === 'gov' && label.nodeId !== null;
      element.className = cn('map-label', `map-label-${lit ? 'region' : label.kind}`, label.kind === 'gov' && !lit && label.minor && 'map-label-minor');
      const callout = lit ? PILL_CALLOUT[label.id] : undefined;
      const placement = callout ?? (label.kind === 'house' ? { anchor: 'bottom' as const, offset: [0, -18] as [number, number] } : label.kind === 'hub' ? { anchor: 'bottom' as const, offset: [0, -16] as [number, number] } : { anchor: 'center' as const, offset: [0, 0] as [number, number] });
      markers.push(new maplibregl.Marker({ element, anchor: placement.anchor, offset: placement.offset }).setLngLat([label.lngLat[0], label.lngLat[1]]).addTo(map));
      next.set(label.id, element);
    }
    setAnchors(next);
    return () => {
      for (const marker of markers) marker.remove();
      setAnchors(new Map());
    };
  }, [labels, ready]);

  const activate = (nodeId: NodeId) => {
    const node = snapshot.nodes[nodeId];
    if (node === undefined) return;
    if (node.level === 'house') onOpenHouse(node.id);
    else onFocus(node.id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && focus.parentId !== null) onFocus(focus.parentId);
  };

  const hoverNode = hover?.kind === 'node' ? snapshot.nodes[hover.nodeId] : undefined;
  const container = containerRef.current;
  const width = container?.clientWidth ?? 1;
  const height = container?.clientHeight ?? 1;
  const levels: readonly MapLevel[] = ['country', 'region', 'neighborhood'];

  if (failed) {
    return (
      <div className="p-4">
        <InlineAlert tone="ai_anomaly">{t('map.webglUnavailable')}</InlineAlert>
        <div className="mt-3">{viewSwitch}</div>
      </div>
    );
  }

  return (
    <div className="map-stage relative" data-level={level} onKeyDown={onKeyDown} lang={language}>
      <div ref={containerRef} className="map-canvas" role="region" aria-label={t('map.aria')} />
      {!ready && <div className="map-loading" aria-hidden="true" />}

      {/* HUD: breadcrumb + level. */}
      <div className="map-hud left-3 top-3 max-w-[calc(100%-6rem)] px-2 py-1.5 sm:max-w-[60%]">
        <GridBreadcrumbs path={path} onSelect={onFocus} />
      </div>
      <div className="map-hud right-3 top-3 flex flex-col items-end gap-2 p-1.5">
        {viewSwitch}
      </div>
      <div className="map-hud right-3 top-[4.25rem] flex flex-col p-1" role="group" aria-label={t('map.controls')}>
        <button type="button" className="map-ctrl focus-ring" aria-label={t('grid.zoomIn')} title={t('grid.zoomIn')} onClick={() => mapRef.current?.zoomIn({ duration: 400 })}>
          <Plus aria-hidden="true" className="size-4" />
        </button>
        <button type="button" className="map-ctrl focus-ring" aria-label={t('grid.zoomOut')} title={t('grid.zoomOut')} onClick={() => mapRef.current?.zoomOut({ duration: 400 })}>
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <button
          type="button"
          className="map-ctrl focus-ring"
          aria-label={tilted ? t('map.view2d') : t('map.view3d')}
          title={tilted ? t('map.view2d') : t('map.view3d')}
          onClick={() => {
            const map = mapRef.current;
            if (map === null) return;
            map.easeTo({ pitch: tilted ? 0 : levelPitch(level), bearing: tilted ? 0 : -14, duration: 700, easing: EASE });
          }}
        >
          {tilted ? <Square aria-hidden="true" className="size-4" /> : <Box aria-hidden="true" className="size-4" />}
        </button>
        <button type="button" className="map-ctrl focus-ring" aria-label={t('grid.resetView')} title={t('grid.resetView')} onClick={() => onFocus(snapshot.rootId)}>
          <Home aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div className="map-hud bottom-3 left-3 max-w-[calc(100%-1.5rem)] px-3 py-2 sm:max-w-[26rem]">
        <ol className="flex items-center gap-1.5 text-xs" aria-label={t('map.levelLabel')}>
          {levels.map((item, index) => (
            <li key={item} className="flex items-center gap-1.5" aria-current={item === level ? 'step' : undefined}>
              {index > 0 && <span aria-hidden="true" className="h-px w-3 bg-line-strong" />}
              <span className={cn('map-level', item === level && 'is-active')}>{t(`map.level.${item}`)}</span>
            </li>
          ))}
        </ol>
        <p className="mt-1 text-[0.6875rem] leading-snug text-ink-muted">
          {level === 'country' ? t('map.noteCountry') : t('map.noteIllustrative')}
          {offline && <span className="block">{t('map.offline')}</span>}
        </p>
        {level === 'neighborhood' && (
          <p className="mt-1 flex items-center gap-1 text-[0.6875rem] text-ink-muted">
            <Sun aria-hidden="true" className="size-3" />
            {t('map.solarRoof')}
          </p>
        )}
      </div>

      {hover !== null && hoverEnabled && (hoverNode !== undefined ? (
        <NodeHoverCard node={hoverNode} leftPct={(hover.x / width) * 100} topPct={(hover.y / height) * 100} />
      ) : hover.kind === 'dim' ? (
        <div role="tooltip" className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg px-3 py-2 text-sm surface-glass" style={{ left: hover.x, top: hover.y - 12 }}>
          <p className="font-semibold text-ink">{hover.name}</p>
          <p className="text-xs text-ink-muted">{t('grid.notMonitored')}</p>
        </div>
      ) : null)}

      {labels.map((label) => {
        const anchor = anchors.get(label.id);
        return anchor === undefined ? null : createPortal(<LabelContent label={label} node={label.nodeId === null ? undefined : snapshot.nodes[label.nodeId]} onActivate={activate} />, anchor, label.id);
      })}
    </div>
  );
}

function levelPitch(level: MapLevel): number {
  return level === 'country' ? 48 : level === 'region' ? 54 : 60;
}
