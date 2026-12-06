/**
 * Merges governorate outlines into one outline per dispatch region (pure 2D, no imports, so
 * scripts/verify-geo.mjs can load it directly with Node's type stripping).
 * ---------------------------------------------------------------------------
 * The simplified governorate rings do not share every vertex along a common border (each ring
 * is simplified on its own), so an exact boolean union is not possible. Instead:
 *   1. an edge is internal when points at 25 / 50 / 75 % of it lie within `eps` (km) of a ring
 *      of another member governorate; every other edge is external;
 *   2. each ring's runs of external edges become open chains (rings with no internal edge are
 *      kept whole: islands, members without a neighbour in the region);
 *   3. chains are joined end → nearest unused start until the loop closes. All inputs share one
 *      winding, so the joined loops keep it.
 * The result has no internal border, so the region extrudes as one seamless slab.
 */
export type Pt = readonly [number, number];

function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = dx * dx + dz * dz;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}

function nearRing(p: Pt, ring: readonly Pt[], eps: number): boolean {
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (a !== undefined && b !== undefined && segmentDistance(p, a, b) < eps) return true;
  }
  return false;
}

export function ringArea(ring: readonly Pt[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const p = ring[i];
    const q = ring[j];
    if (p !== undefined && q !== undefined) sum += q[0] * p[1] - p[0] * q[1];
  }
  return sum / 2;
}

/**
 * Union of the members' rings (`members[i]` = all rings of one governorate). Returns outer rings
 * only, largest first; slivers under `minArea` (km²) are dropped.
 */
export function unionRings(members: readonly (readonly (readonly Pt[])[])[], eps = 1.2, minArea = 0.5): Pt[][] {
  const chains: Pt[][] = [];
  const closed: Pt[][] = [];
  members.forEach((rings, gi) => {
    const others = members.flatMap((rs, gj) => (gj === gi ? [] : rs));
    for (const ring of rings) {
      const n = ring.length;
      if (n < 3) continue;
      const external = ring.map((p, i) => {
        const q = ring[(i + 1) % n] ?? p;
        return ![0.25, 0.5, 0.75].every((t) => {
          const m: Pt = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
          return others.some((o) => nearRing(m, o, eps));
        });
      });
      const start = external.indexOf(false);
      if (start === -1) {
        closed.push([...ring]);
        continue;
      }
      let current: Pt[] | null = null;
      for (let k = 1; k <= n; k += 1) {
        const i = (start + k) % n;
        const p = ring[i];
        const q = ring[(i + 1) % n];
        if (p === undefined || q === undefined) continue;
        if (external[i] === true) {
          current ??= [p];
          current.push(q);
        } else if (current !== null) {
          chains.push(current);
          current = null;
        }
      }
      if (current !== null) chains.push(current);
    }
  });
  const used = new Set<number>();
  chains.forEach((chain, s) => {
    if (used.has(s)) return;
    used.add(s);
    const ring = [...chain];
    for (let guard = 0; guard < chains.length; guard += 1) {
      const end = ring[ring.length - 1];
      const first = ring[0];
      if (end === undefined || first === undefined) break;
      let best = -1;
      let bestD = Math.hypot(end[0] - first[0], end[1] - first[1]);
      chains.forEach((other, t) => {
        const a = other[0];
        if (used.has(t) || a === undefined) return;
        const d = Math.hypot(end[0] - a[0], end[1] - a[1]);
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      });
      if (best === -1) break;
      used.add(best);
      ring.push(...(chains[best] ?? []));
    }
    closed.push(ring);
  });
  const cleaned = closed.map((ring) => ring.filter((p, i) => {
    const q = ring[(i + ring.length - 1) % ring.length];
    return q === undefined || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6;
  }));
  const sign = Math.sign(members.flat().reduce((sum, ring) => sum + ringArea(ring), 0)) || 1;
  return cleaned.filter((ring) => ring.length >= 3 && ringArea(ring) * sign >= minArea).sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)));
}
