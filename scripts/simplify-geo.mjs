/**
 * Builds src/data/tunisiaSimplified.json from src/data/tunisiaGovernorates.geojson
 * for the Three.js grid map: Douglas–Peucker simplified outer rings (holes and
 * tiny islets dropped), coordinates rounded to 4 decimals (~10 m).
 *
 *   node scripts/simplify-geo.mjs [toleranceDeg=0.004]
 *   node scripts/verify-geo.mjs   (hard 24/24 check, run after every rebuild)
 *
 * Source: geoBoundaries gbOpen TUN ADM1 (OpenStreetMap, ODbL).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tolerance = Number(process.argv[2] ?? 0.004);
const MIN_AREA_DEG2 = 0.0004; // drop islets under ~4 km²

function perpendicular(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  if (len === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function douglasPeucker(points, eps) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop();
    let maxDist = 0;
    let index = -1;
    for (let i = start + 1; i < end; i += 1) {
      const d = perpendicular(points[i], points[start], points[end]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (index !== -1 && maxDist > eps) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

function area(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) sum += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return sum / 2;
}

function orient(p, q, r) {
  return Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
}

function segmentsCross(a, b, c, d) {
  return orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;
}

/**
 * Removes self-intersections with 2-opt moves: when edge i→i+1 crosses edge
 * j→j+1, reversing the vertices i+1..j uncrosses them without dropping a point.
 * Each move shortens the ring, so the loop terminates. Some source outlines
 * (Ben Arous, Sfax, Sousse, Médenine) cross themselves, and earcut then drops
 * or mangles the extruded cap of that governorate.
 */
function untangle(ring) {
  const out = ring.slice();
  const n = out.length;
  for (let guard = 0; guard < n * n; guard += 1) {
    let fixed = false;
    for (let i = 0; i < n && !fixed; i += 1) {
      for (let j = i + 2; j < n && !fixed; j += 1) {
        if (i === 0 && j === n - 1) continue;
        if (segmentsCross(out[i], out[(i + 1) % n], out[j], out[(j + 1) % n])) {
          const middle = out.slice(i + 1, j + 1).reverse();
          out.splice(i + 1, middle.length, ...middle);
          fixed = true;
        }
      }
    }
    if (!fixed) return out;
  }
  return out;
}

/** Drops repeated and exactly collinear vertices (they make earcut emit slivers). */
function clean(ring) {
  const dedup = ring.filter((p, i) => {
    const q = ring[(i + ring.length - 1) % ring.length];
    return p[0] !== q[0] || p[1] !== q[1];
  });
  return dedup.filter((p, i) => orient(dedup[(i + dedup.length - 1) % dedup.length], p, dedup[(i + 1) % dedup.length]) !== 0);
}

function simplifyRing(ring) {
  // Open ring (no repeated closing point), split in two halves so DP keeps a real polygon.
  const open = ring.slice(0, ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? -1 : undefined);
  const mid = Math.floor(open.length / 2);
  const first = douglasPeucker(open.slice(0, mid + 1), tolerance);
  const second = douglasPeucker([...open.slice(mid), open[0]], tolerance);
  const rounded = [...first.slice(0, -1), ...second.slice(0, -1)].map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]);
  const out = clean(untangle(clean(rounded)));
  return out.length >= 3 ? out : null;
}

const source = JSON.parse(readFileSync(`${root}src/data/tunisiaGovernorates.geojson`, 'utf8'));
let before = 0;
let after = 0;
const governorates = source.features.map((feature) => {
  const { iso, labelLng, labelLat } = feature.properties;
  const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  const rings = [];
  for (const polygon of polygons) {
    const outer = polygon[0];
    before += outer.length;
    if (Math.abs(area(outer)) < MIN_AREA_DEG2) continue;
    const ring = simplifyRing(outer);
    if (ring === null) continue;
    // Counter-clockwise (positive area) for consistent extrusion.
    if (area(ring) < 0) ring.reverse();
    after += ring.length;
    rings.push(ring);
  }
  return { iso, label: [labelLng, labelLat], rings };
});

writeFileSync(
  `${root}src/data/tunisiaSimplified.json`,
  JSON.stringify({ source: 'geoBoundaries gbOpen TUN ADM1 (OpenStreetMap, ODbL), simplified', tolerance, governorates }),
);
console.log(`governorates: ${governorates.length}, outer-ring vertices: ${before} -> ${after}`);
