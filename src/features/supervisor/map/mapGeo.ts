/**
 * Geography for the 3D grid map.
 * ---------------------------------------------------------------------------
 * - Governorate outlines: geoBoundaries gbOpen TUN ADM1 (simplified, from
 *   OpenStreetMap, ODbL), further simplified and trimmed in src/data.
 * - Neighbourhood hubs: approximate real locations of the demo's eight
 *   neighbourhoods (labelled "approximate" on the map).
 * - Substations, feeder routes and house positions are an illustrative layout
 *   generated around those hubs: the demo has no real street geometry.
 */
import type { Feature, FeatureCollection, LineString, MultiPolygon, Point, Polygon, Position } from 'geojson';
import type { AreaNode, GridSnapshot, HouseNode, NodeId, NodeState } from '@/types';
import type { TranslationKey } from '@/i18n/useT';
import governoratesRaw from '@/data/tunisiaGovernorates.geojson?raw';

export type LngLat = readonly [number, number];

export const ZOOM_REGION = 8.5;
export const ZOOM_STREET = 13.5;
export const TUNISIA_BOUNDS: readonly [LngLat, LngLat] = [
  [7.5, 30.2],
  [11.6, 37.55],
];

export type MapLevel = 'country' | 'region' | 'neighborhood';

export function levelForZoom(zoom: number): MapLevel {
  if (zoom >= ZOOM_STREET) return 'neighborhood';
  if (zoom >= ZOOM_REGION) return 'region';
  return 'country';
}

/* ----------------------------------------------------------- Governorates */
interface GovernorateDef {
  readonly key: TranslationKey;
  readonly nodeId?: NodeId;
}

/** ISO 3166-2:TN code → display key and, for the monitored three, the grid node. */
export const GOVERNORATE_BY_ISO: Readonly<Record<string, GovernorateDef>> = {
  'TN-11': { key: 'gov.tunis', nodeId: 'rg_tunis' },
  'TN-12': { key: 'gov.ariana', nodeId: 'rg_ariana' },
  'TN-13': { key: 'gov.benArous' },
  'TN-14': { key: 'gov.manouba' },
  'TN-21': { key: 'gov.nabeul' },
  'TN-22': { key: 'gov.zaghouan' },
  'TN-23': { key: 'gov.bizerte' },
  'TN-31': { key: 'gov.beja' },
  'TN-32': { key: 'gov.jendouba' },
  'TN-33': { key: 'gov.kef' },
  'TN-34': { key: 'gov.siliana' },
  'TN-41': { key: 'gov.kairouan' },
  'TN-42': { key: 'gov.kasserine' },
  'TN-43': { key: 'gov.sidiBouzid' },
  'TN-51': { key: 'gov.sousse', nodeId: 'rg_sousse' },
  'TN-52': { key: 'gov.monastir' },
  'TN-53': { key: 'gov.mahdia' },
  'TN-61': { key: 'gov.sfax' },
  'TN-71': { key: 'gov.gafsa' },
  'TN-72': { key: 'gov.tozeur' },
  'TN-73': { key: 'gov.kebili' },
  'TN-81': { key: 'gov.gabes' },
  'TN-82': { key: 'gov.medenine' },
  'TN-83': { key: 'gov.tataouine' },
};

export interface GovernorateShape {
  readonly iso: string;
  readonly key: TranslationKey;
  readonly nodeId: NodeId | null;
  readonly label: LngLat;
  readonly geometry: Polygon | MultiPolygon;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseGovernorates(text: string): readonly GovernorateShape[] {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.features)) return [];
  const shapes: GovernorateShape[] = [];
  for (const feature of parsed.features as unknown[]) {
    if (!isRecord(feature) || !isRecord(feature.properties) || !isRecord(feature.geometry)) continue;
    const { iso, labelLng, labelLat } = feature.properties;
    const type = feature.geometry.type;
    if (typeof iso !== 'string' || typeof labelLng !== 'number' || typeof labelLat !== 'number') continue;
    if ((type !== 'Polygon' && type !== 'MultiPolygon') || !Array.isArray(feature.geometry.coordinates)) continue;
    const def = GOVERNORATE_BY_ISO[iso];
    if (def === undefined) continue;
    shapes.push({
      iso,
      key: def.key,
      nodeId: def.nodeId ?? null,
      label: [labelLng, labelLat],
      geometry: feature.geometry as unknown as Polygon | MultiPolygon,
    });
  }
  return shapes;
}

export const GOVERNORATES: readonly GovernorateShape[] = parseGovernorates(governoratesRaw);

function ringContains(ring: readonly Position[], [x, y]: LngLat): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a === undefined || b === undefined) continue;
    const ax = a[0] ?? 0;
    const ay = a[1] ?? 0;
    const bx = b[0] ?? 0;
    const by = b[1] ?? 0;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

export function governorateAt(point: LngLat): GovernorateShape | undefined {
  return GOVERNORATES.find((shape) => {
    const polygons = shape.geometry.type === 'Polygon' ? [shape.geometry.coordinates] : shape.geometry.coordinates;
    return polygons.some((polygon) => {
      const outer = polygon[0];
      return outer !== undefined && ringContains(outer, point) && !polygon.slice(1).some((hole) => ringContains(hole, point));
    });
  });
}

/* ------------------------------------------------------- Hubs and houses */
/** Approximate real centre of each demo neighbourhood. */
const NEIGHBORHOOD_LNGLAT: Readonly<Record<NodeId, LngLat>> = {
  nb_ennasr: [10.163, 36.858],
  nb_riad_el_andalous: [10.177, 36.876],
  nb_ghazela: [10.188, 36.896],
  nb_el_manar: [10.156, 36.838],
  nb_la_marsa: [10.324, 36.878],
  nb_berges_du_lac: [10.24, 36.838],
  nb_sahloul: [10.59, 35.836],
  nb_khezama: [10.612, 35.848],
};

/** Illustrative substation per monitored governorate (feeder origin). */
const SUBSTATION_LNGLAT: Readonly<Record<NodeId, LngLat>> = {
  rg_ariana: [10.152, 36.902],
  rg_tunis: [10.205, 36.812],
  rg_sousse: [10.566, 35.812],
};

const M_PER_DEG_LAT = 111_320;

function offset([lng, lat]: LngLat, eastM: number, northM: number): LngLat {
  return [lng + eastM / (M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180)), lat + northM / M_PER_DEG_LAT];
}

function rectangle(center: LngLat, widthM: number, depthM: number): Position[] {
  const corners: readonly (readonly [number, number])[] = [
    [-widthM / 2, -depthM / 2],
    [widthM / 2, -depthM / 2],
    [widthM / 2, depthM / 2],
    [-widthM / 2, depthM / 2],
    [-widthM / 2, -depthM / 2],
  ];
  return corners.map(([east, north]) => [...offset(center, east, north)]);
}

export function substationFor(regionId: NodeId): LngLat | undefined {
  return SUBSTATION_LNGLAT[regionId];
}

export function hubFor(neighborhoodId: NodeId): LngLat | undefined {
  return NEIGHBORHOOD_LNGLAT[neighborhoodId];
}

const HOUSE_SPACING_M = 38;
const ROW_GAP_M = 54;
const STREET_OFFSET_M = 70;

/** Illustrative lot for the n-th house of a neighbourhood: two rows facing a street east of the hub. */
export function houseLngLat(neighborhoodId: NodeId, index: number, count: number): LngLat | undefined {
  const hub = hubFor(neighborhoodId);
  if (hub === undefined) return undefined;
  const perRow = Math.max(1, Math.ceil(count / 2));
  const row = Math.floor(index / perRow);
  const col = index % perRow;
  const east = STREET_OFFSET_M + col * HOUSE_SPACING_M;
  const north = (row === 0 ? 1 : -1) * (ROW_GAP_M / 2);
  return offset(hub, east, north);
}

/* --------------------------------------------------------- Feature sets */
export interface GovernorateProps {
  readonly iso: string;
  readonly monitored: boolean;
  readonly state: NodeState | 'none';
  readonly nodeId: string;
}

export interface HubProps {
  readonly nodeId: string;
  readonly state: NodeState;
}

export interface HouseProps {
  readonly nodeId: string;
  readonly state: NodeState;
  readonly prosumer: boolean;
}

export interface LineProps {
  readonly state: NodeState;
}

export interface MapPlace {
  readonly nodeId: NodeId;
  readonly kind: 'region' | 'neighborhood' | 'house';
  readonly lngLat: LngLat;
}

export interface MapData {
  readonly governorates: FeatureCollection<Polygon | MultiPolygon, GovernorateProps>;
  readonly arcs: FeatureCollection<LineString, LineProps>;
  readonly feeders: FeatureCollection<LineString, LineProps>;
  readonly hubs: FeatureCollection<Point, HubProps>;
  readonly drops: FeatureCollection<LineString, LineProps>;
  readonly houses: FeatureCollection<Polygon, HouseProps>;
  readonly roofs: FeatureCollection<Polygon, HouseProps>;
  readonly beacons: FeatureCollection<Point, HouseProps>;
  readonly places: readonly MapPlace[];
}

/** Gentle 2D curve between two points (quadratic Bézier, bulging to the left of a → b). */
function arc(a: LngLat, b: LngLat, bulge = 0.22, steps = 32): Position[] {
  const mid: LngLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const control: LngLat = [mid[0] - dy * bulge, mid[1] + dx * bulge];
  const points: Position[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    points.push([u * u * a[0] + 2 * u * t * control[0] + t * t * b[0], u * u * a[1] + 2 * u * t * control[1] + t * t * b[1]]);
  }
  return points;
}

function areaNode(snapshot: GridSnapshot, id: NodeId): AreaNode | undefined {
  const node = snapshot.nodes[id];
  return node !== undefined && node.level !== 'house' ? node : undefined;
}

function houseNode(snapshot: GridSnapshot, id: NodeId): HouseNode | undefined {
  const node = snapshot.nodes[id];
  return node !== undefined && node.level === 'house' ? node : undefined;
}

const HOUSE_W_M = 15;
const HOUSE_D_M = 11;
const ROOF_W_M = 9;
const ROOF_D_M = 6;

export function buildMapData(snapshot: GridSnapshot): MapData {
  const governorates: Feature<Polygon | MultiPolygon, GovernorateProps>[] = GOVERNORATES.map((shape) => {
    const node = shape.nodeId === null ? undefined : areaNode(snapshot, shape.nodeId);
    return {
      type: 'Feature',
      id: GOVERNORATES.indexOf(shape),
      properties: { iso: shape.iso, monitored: node !== undefined, state: node?.state ?? 'none', nodeId: node?.id ?? '' },
      geometry: shape.geometry,
    };
  });

  const regions = GOVERNORATES.flatMap((shape) => {
    const node = shape.nodeId === null ? undefined : areaNode(snapshot, shape.nodeId);
    const station = node === undefined ? undefined : substationFor(node.id);
    return node === undefined || station === undefined ? [] : [{ node, station }];
  });

  const arcs: Feature<LineString, LineProps>[] = [];
  for (let i = 0; i < regions.length; i += 1) {
    for (let j = i + 1; j < regions.length; j += 1) {
      const a = regions[i];
      const b = regions[j];
      if (a === undefined || b === undefined) continue;
      const worst = a.node.state === 'normal' ? b.node.state : a.node.state;
      arcs.push({ type: 'Feature', properties: { state: worst }, geometry: { type: 'LineString', coordinates: arc(a.station, b.station) } });
    }
  }

  const feeders: Feature<LineString, LineProps>[] = [];
  const hubs: Feature<Point, HubProps>[] = [];
  const drops: Feature<LineString, LineProps>[] = [];
  const houses: Feature<Polygon, HouseProps>[] = [];
  const roofs: Feature<Polygon, HouseProps>[] = [];
  const beacons: Feature<Point, HouseProps>[] = [];
  const places: MapPlace[] = regions.map(({ node, station }) => ({ nodeId: node.id, kind: 'region', lngLat: station }));

  for (const { node: region, station } of regions) {
    for (const hoodId of region.childIds) {
      const hood = areaNode(snapshot, hoodId);
      const hub = hubFor(hoodId);
      if (hood === undefined || hub === undefined) continue;
      feeders.push({ type: 'Feature', properties: { state: hood.state }, geometry: { type: 'LineString', coordinates: arc(station, hub, 0.12, 24) } });
      hubs.push({ type: 'Feature', properties: { nodeId: hood.id, state: hood.state }, geometry: { type: 'Point', coordinates: [...hub] } });
      places.push({ nodeId: hood.id, kind: 'neighborhood', lngLat: hub });
      hood.childIds.forEach((id, index) => {
        const house = houseNode(snapshot, id);
        const at = houseLngLat(hood.id, index, hood.childIds.length);
        if (house === undefined || at === undefined) return;
        const props: HouseProps = { nodeId: house.id, state: house.state, prosumer: house.isProsumer };
        // Service drop: hub → street → lot.
        const curb = offset(at, 0, (at[1] > hub[1] ? -1 : 1) * 14);
        drops.push({ type: 'Feature', properties: { state: house.state }, geometry: { type: 'LineString', coordinates: [[...hub], [...offset(hub, 40, 0)], [...curb], [...at]] } });
        houses.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [rectangle(at, HOUSE_W_M, HOUSE_D_M)] } });
        if (house.isProsumer) roofs.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [rectangle(offset(at, 0, 1.5), ROOF_W_M, ROOF_D_M)] } });
        if (house.state !== 'normal' && house.state !== 'prosumer_exporting') beacons.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [...at] } });
        places.push({ nodeId: house.id, kind: 'house', lngLat: at });
      });
    }
  }

  const collection = <G extends Polygon | MultiPolygon | LineString | Point, P>(features: Feature<G, P>[]): FeatureCollection<G, P> => ({ type: 'FeatureCollection', features });
  return {
    governorates: collection(governorates),
    arcs: collection(arcs),
    feeders: collection(feeders),
    hubs: collection(hubs),
    drops: collection(drops),
    houses: collection(houses),
    roofs: collection(roofs),
    beacons: collection(beacons),
    places,
  };
}

/** Bounding box (west, south, east, north) around a set of points, padded in metres. */
export function boundsAround(points: readonly LngLat[], padM: number): readonly [LngLat, LngLat] | undefined {
  const first = points[0];
  if (first === undefined) return undefined;
  let west = first[0];
  let east = first[0];
  let south = first[1];
  let north = first[1];
  for (const [lng, lat] of points) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [offset([west, south], -padM, -padM), offset([east, north], padM, padM)];
}
