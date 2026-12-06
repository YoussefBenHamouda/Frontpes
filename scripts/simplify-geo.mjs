/**
 * Builds src/data/tunisiaSimplified.json from src/data/tunisiaGovernorates.geojson
 * for the Three.js grid map: Douglas–Peucker simplified outer rings (holes and
 * tiny islets dropped), coordinates rounded to 4 decimals (~10 m).
 *
 *   node scripts/simplify-geo.mjs [toleranceDeg=0.004]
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

function simplifyRing(ring) {
  // Open ring (no repeated closing point), split in two halves so DP keeps a real polygon.
  const open = ring.slice(0, ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? -1 : undefined);
  const mid = Math.floor(open.length / 2);
  const first = douglasPeucker(open.slice(0, mid + 1), tolerance);
  const second = douglasPeucker([...open.slice(mid), open[0]], tolerance);
  const out = [...first.slice(0, -1), ...second.slice(0, -1)].map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]);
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
