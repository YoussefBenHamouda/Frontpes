/**
 * Pure 2D geometry for the tiered map (world km, x east, z south). No three.js.
 * Delegations and sectors have no real polygons in the demo data, so a parent
 * polygon is partitioned among its children with a clipped Voronoi diagram
 * around illustrative seeds. A backend that ships real polygons replaces this.
 */
import type { PolarAnchor } from '@/types';
import { poleOfInaccessibility, type XZ } from './mapGeo';

export interface Cell {
  readonly ring: readonly XZ[];
  /** Visual interior centre (pole of inaccessibility): labels and camera anchor here. */
  readonly center: XZ;
  readonly seed: XZ;
  /** Largest distance from the centre to the ring (km). */
  readonly radius: number;
}

export function ringBounds(ring: readonly XZ[]): { minX: number; maxX: number; minZ: number; maxZ: number } {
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
  return { minX, maxX, minZ, maxZ };
}

export function ringCentroid(ring: readonly XZ[]): XZ {
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const p = ring[i];
    const q = ring[j];
    if (p === undefined || q === undefined) continue;
    const f = q[0] * p[1] - p[0] * q[1];
    a += f;
    cx += (q[0] + p[0]) * f;
    cz += (q[1] + p[1]) * f;
  }
  if (Math.abs(a) < 1e-9) return ring[0] ?? [0, 0];
  return [cx / (3 * a), cz / (3 * a)];
}

export function pointInRing(ring: readonly XZ[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a === undefined || b === undefined) continue;
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Sutherland–Hodgman against the half plane `(p - mid) · n <= 0`. */
function clipHalfPlane(ring: readonly XZ[], mid: XZ, nx: number, nz: number): XZ[] {
  const out: XZ[] = [];
  const side = (p: XZ) => (p[0] - mid[0]) * nx + (p[1] - mid[1]) * nz;
  for (let i = 0; i < ring.length; i += 1) {
    const cur = ring[i];
    const prev = ring[(i + ring.length - 1) % ring.length];
    if (cur === undefined || prev === undefined) continue;
    const dc = side(cur);
    const dp = side(prev);
    if ((dc <= 0) !== (dp <= 0)) {
      const t = dp / (dp - dc);
      out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
    }
    if (dc <= 0) out.push(cur);
  }
  return out;
}

/** Distance from `from` along `angleDeg` (clockwise from north) to the first ring edge. */
function rayDistance(ring: readonly XZ[], from: XZ, angleDeg: number): number {
  const a = (angleDeg * Math.PI) / 180;
  const dx = Math.sin(a);
  const dz = -Math.cos(a);
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const p = ring[i];
    const q = ring[j];
    if (p === undefined || q === undefined) continue;
    const ex = q[0] - p[0];
    const ez = q[1] - p[1];
    const det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-12) continue;
    const t = ((p[0] - from[0]) * ez - (p[1] - from[1]) * ex) / det;
    const u = ((p[0] - from[0]) * dz - (p[1] - from[1]) * dx) / det;
    if (t > 1e-6 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return best;
}

/** Seed inside `ring`: the polygon's interior centre pushed along the anchor direction, never past the boundary. */
export function seedFromAnchor(ring: readonly XZ[], center: XZ, anchor: PolarAnchor): XZ {
  const reach = rayDistance(ring, center, anchor.angleDeg);
  const dist = Number.isFinite(reach) ? reach * anchor.reach * 0.88 : 0;
  const a = (anchor.angleDeg * Math.PI) / 180;
  return [center[0] + Math.sin(a) * dist, center[1] - Math.cos(a) * dist];
}

function shrink(ring: readonly XZ[], about: XZ, scale: number): XZ[] {
  return ring.map(([x, z]) => [about[0] + (x - about[0]) * scale, about[1] + (z - about[1]) * scale]);
}

/** Splits `boundary` into one cell per seed (clipped Voronoi). Cells are inset slightly so neighbours show a channel. */
export function partition(boundary: readonly XZ[], seeds: readonly XZ[], inset = 0.94): Cell[] {
  return seeds.map((seed, i) => {
    let ring: XZ[] = [...boundary];
    seeds.forEach((other, j) => {
      if (i === j || ring.length < 3) return;
      const nx = other[0] - seed[0];
      const nz = other[1] - seed[1];
      const mid: XZ = [(seed[0] + other[0]) / 2, (seed[1] + other[1]) / 2];
      ring = clipHalfPlane(ring, mid, nx, nz);
    });
    if (ring.length < 3) ring = [[seed[0] - 0.05, seed[1] - 0.05], [seed[0] + 0.05, seed[1] - 0.05], [seed[0] + 0.05, seed[1] + 0.05], [seed[0] - 0.05, seed[1] + 0.05]];
    const centroid = ringCentroid(ring);
    const shrunk = shrink(ring, pointInRing(ring, centroid[0], centroid[1]) ? centroid : seed, inset);
    const center = shrunk.length > 2 ? poleOfInaccessibility(shrunk) : seed;
    let radius = 0.05;
    for (const [x, z] of shrunk) radius = Math.max(radius, Math.hypot(x - center[0], z - center[1]));
    return { ring: shrunk, center, seed, radius };
  });
}

/** Stable counter-clockwise winding (three.js Shape expects it for solid caps). */
export function signedArea(ring: readonly XZ[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const p = ring[i];
    const q = ring[j];
    if (p === undefined || q === undefined) continue;
    a += q[0] * p[1] - p[0] * q[1];
  }
  return a / 2;
}

/**
 * Label point for a group of polygons (a dispatch zone): the mean of the member
 * centres when that falls inside one member, else the centre of the largest member.
 */
export function groupLabelPoint(members: readonly { readonly rings: readonly (readonly XZ[])[]; readonly label: XZ }[]): XZ {
  const mean: XZ = [members.reduce((s, m) => s + m.label[0], 0) / members.length, members.reduce((s, m) => s + m.label[1], 0) / members.length];
  if (members.some((m) => m.rings.some((ring) => pointInRing(ring, mean[0], mean[1])))) return mean;
  let best = members[0];
  let bestArea = -Infinity;
  for (const m of members) {
    const area = Math.abs(signedArea(m.rings[0] ?? []));
    if (area > bestArea) {
      bestArea = area;
      best = m;
    }
  }
  return best?.label ?? mean;
}
