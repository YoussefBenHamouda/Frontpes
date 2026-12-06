/**
 * Geography for the 3D grid map (Three.js).
 * ---------------------------------------------------------------------------
 * - Governorate outlines: geoBoundaries gbOpen TUN ADM1 (OpenStreetMap, ODbL),
 *   pre-simplified by scripts/simplify-geo.mjs into src/data/tunisiaSimplified.json.
 * - Everything else (substations, delegation hubs, house lots, street blocks)
 *   comes from the grid snapshot (`node.geo`, `node.feeder`, `node.block`).
 *
 * World space: 1 unit = 1 km on a local equirectangular plane centred on
 * Tunisia; +x is east, -z is north, +y is up.
 */
import type { TranslationKey } from '@/i18n/useT';
import simplified from '@/data/tunisiaSimplified.json';
import { GOVERNORATE_KEY_BY_ISO } from './mapMeta';

export { levelForDistance, MAP_LEVELS, type MapLevel } from './mapMeta';

export type LngLat = readonly [number, number];
export type XZ = readonly [number, number];

const ORIGIN: LngLat = [9.55, 33.9];
const KM_PER_DEG_LAT = 110.574;
const KM_PER_DEG_LNG = 111.32 * Math.cos((ORIGIN[1] * Math.PI) / 180);

export function project(lng: number, lat: number): XZ {
  return [(lng - ORIGIN[0]) * KM_PER_DEG_LNG, -(lat - ORIGIN[1]) * KM_PER_DEG_LAT];
}

export interface GovernorateShape {
  readonly iso: string;
  readonly key: TranslationKey;
  readonly label: XZ;
  /** Outer rings in world space, counter-clockwise in lng/lat. */
  readonly rings: readonly (readonly XZ[])[];
  /** Bounding radius (km) around the label point, for camera framing. */
  readonly radiusKm: number;
}

interface RawGovernorate {
  readonly iso: string;
  readonly label: readonly number[];
  readonly rings: readonly (readonly (readonly number[])[])[];
}

function parse(raw: { readonly governorates: readonly RawGovernorate[] }): readonly GovernorateShape[] {
  const shapes: GovernorateShape[] = [];
  for (const gov of raw.governorates) {
    const key = GOVERNORATE_KEY_BY_ISO[gov.iso];
    const [labelLng, labelLat] = gov.label;
    if (key === undefined || labelLng === undefined || labelLat === undefined) continue;
    const label = project(labelLng, labelLat);
    let radius = 1;
    const rings = gov.rings.map((ring) =>
      ring.map(([lng = 0, lat = 0]) => {
        const point = project(lng, lat);
        radius = Math.max(radius, Math.hypot(point[0] - label[0], point[1] - label[1]));
        return point;
      }),
    );
    shapes.push({ iso: gov.iso, key, label, rings, radiusKm: radius });
  }
  return shapes;
}

export const GOVERNORATES: readonly GovernorateShape[] = parse(simplified as { readonly governorates: readonly RawGovernorate[] });

/** World-space bounds of the country (km). */
export const COUNTRY_BOUNDS = (() => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const shape of GOVERNORATES) {
    for (const ring of shape.rings) {
      for (const [x, z] of ring) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      }
    }
  }
  return { minX, maxX, minZ, maxZ, centerX: (minX + maxX) / 2, centerZ: (minZ + maxZ) / 2, radius: Math.hypot(maxX - minX, maxZ - minZ) / 2 };
})();

function ringContains(ring: readonly XZ[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a === undefined || b === undefined) continue;
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function governorateAt(x: number, z: number): GovernorateShape | undefined {
  return GOVERNORATES.find((shape) => shape.rings.some((ring) => ringContains(ring, x, z)));
}
