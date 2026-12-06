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
  /** Largest ring by area (mainland body): label pole, delegation partition. */
  readonly main: readonly XZ[];
  /** Bounding radius (km) around the label point, for camera framing. */
  readonly radiusKm: number;
}

interface RawGovernorate {
  readonly iso: string;
  readonly label: readonly number[];
  readonly rings: readonly (readonly (readonly number[])[])[];
}

function edgeDistance(ring: readonly XZ[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a === undefined || b === undefined) continue;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const t = dx === 0 && dz === 0 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - (a[0] + t * dx), z - (a[1] + t * dz)));
  }
  return best;
}

/** Signed distance to the polygon edge: positive inside, negative outside. */
function signedDistance(ring: readonly XZ[], x: number, z: number): number {
  return (ringContains(ring, x, z) ? 1 : -1) * edgeDistance(ring, x, z);
}

/**
 * Pole of inaccessibility of a ring (the interior point farthest from every
 * edge), found by successive grid refinement. Unlike a bounding-box or
 * centroid anchor it always lies inside curved shapes (Nabeul, Bizerte).
 */
export function poleOfInaccessibility(ring: readonly XZ[]): XZ {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  let best: XZ = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  let bestD = signedDistance(ring, best[0], best[1]);
  let half = Math.max(maxX - minX, maxZ - minZ) / 2;
  let cx = best[0];
  let cz = best[1];
  for (let pass = 0; pass < 7; pass += 1) {
    const step = (half * 2) / 14;
    for (let i = 0; i <= 14; i += 1) {
      for (let j = 0; j <= 14; j += 1) {
        const x = cx - half + i * step;
        const z = cz - half + j * step;
        const d = signedDistance(ring, x, z);
        if (d > bestD) {
          bestD = d;
          best = [x, z];
        }
      }
    }
    cx = best[0];
    cz = best[1];
    half = step * 1.5;
  }
  return best;
}

function ringAreaAbs(ring: readonly XZ[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const p = ring[i];
    const q = ring[j];
    if (p !== undefined && q !== undefined) sum += q[0] * p[1] - p[0] * q[1];
  }
  return Math.abs(sum / 2);
}

/** Largest ring by area (not by vertex count: a jagged islet can have more vertices than the mainland). */
export function largestRing(rings: readonly (readonly XZ[])[]): readonly XZ[] {
  let best: readonly XZ[] = rings[0] ?? [];
  let bestArea = -1;
  for (const ring of rings) {
    const area = ringAreaAbs(ring);
    if (area > bestArea) {
      bestArea = area;
      best = ring;
    }
  }
  return best;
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
    const main = largestRing(rings);
    const pole = main.length > 2 ? poleOfInaccessibility(main) : label;
    radius = 1;
    for (const ring of rings) for (const point of ring) radius = Math.max(radius, Math.hypot(point[0] - pole[0], point[1] - pole[1]));
    shapes.push({ iso: gov.iso, key, label: pole, rings, main, radiusKm: radius });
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

/** Distance (km) from a point to the nearest edge of a governorate: the largest zone radius that cannot overhang a neighbour. */
export function boundaryDistance(shape: GovernorateShape, x: number, z: number): number {
  return Math.min(...shape.rings.map((ring) => edgeDistance(ring, x, z)));
}

export function governorateAt(x: number, z: number): GovernorateShape | undefined {
  return GOVERNORATES.find((shape) => shape.rings.some((ring) => ringContains(ring, x, z)));
}
