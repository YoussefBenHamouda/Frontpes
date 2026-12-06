/**
 * Hard 24/24 check for the 3D grid map geometry:
 *   node scripts/verify-geo.mjs
 * For every ISO code in mapMeta: a simplified entry exists, every ring is a
 * simple (non self-intersecting) polygon, ExtrudeGeometry yields non-empty
 * triangulated caps, the label point lies inside the shape, and EN/FR names
 * plus a regions.ts seed exist. Exits 1 on any failure.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ExtrudeGeometry, Shape, ShapeUtils, Vector2 } from 'three';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(`${root}${p}`, 'utf8');
const data = JSON.parse(read('src/data/tunisiaSimplified.json'));
const meta = read('src/features/supervisor/map/mapMeta.ts');
const regions = read('src/services/mock/regions.ts');
const translations = read('src/i18n/translations.ts');

const keyByIso = Object.fromEntries([...meta.matchAll(/'(TN-\d\d)':\s*'(gov\.\w+)'/g)].map((m) => [m[1], m[2]]));
const frStart = translations.search(/\n(export\s+)?const\s+fr\b/);

function segmentsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
function selfIntersections(ring) {
  let n = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    for (let j = i + 2; j < ring.length; j += 1) {
      if (i === 0 && j === ring.length - 1) continue;
      if (segmentsCross(a, b, ring[j], ring[(j + 1) % ring.length])) n += 1;
    }
  }
  return n;
}
function inside(ring, x, y) {
  let r = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r;
  }
  return r;
}

let failures = 0;
const rows = [];
for (const [iso, key] of Object.entries(keyByIso)) {
  const problems = [];
  const gov = data.governorates.find((g) => g.iso === iso);
  if (!gov) problems.push('no simplified entry');
  let triangles = 0;
  if (gov) {
    if (gov.rings.length === 0) problems.push('no rings');
    gov.rings.forEach((ring, i) => {
      const x = selfIntersections(ring);
      if (x > 0) problems.push(`ring ${i} self-intersects ×${x}`);
      const tris = ShapeUtils.triangulateShape(ring.map(([a, b]) => new Vector2(a, b)), []);
      if (tris.length < ring.length - 2) problems.push(`ring ${i} triangulated ${tris.length}/${ring.length - 2}`);
    });
    const shapes = gov.rings.map((ring) => {
      const s = new Shape();
      ring.forEach(([a, b], i) => (i === 0 ? s.moveTo(a, b) : s.lineTo(a, b)));
      return s;
    });
    const geo = new ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: false });
    triangles = geo.getAttribute('position').count / 3;
    if (!(triangles > 0)) problems.push('empty extrusion');
    if (!gov.rings.some((ring) => inside(ring, gov.label[0], gov.label[1]))) problems.push('label outside shape');
  }
  const en = translations.slice(0, frStart).includes(`"${key}":`);
  const fr = translations.slice(frStart).includes(`"${key}":`);
  if (!en || !fr) problems.push(`missing ${!en ? 'EN' : ''}${!fr ? 'FR' : ''} name`);
  if (!regions.includes(`iso: '${iso}'`)) problems.push('no regions.ts seed');
  if (problems.length > 0) failures += 1;
  rows.push(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${iso} ${key.padEnd(16)} tris=${triangles} ${problems.join('; ')}`);
}
console.log(rows.join('\n'));
const total = Object.keys(keyByIso).length;
console.log(`\n${total - failures}/${total} governorates valid${total === 24 ? '' : ' (expected 24 ISO codes)'}`);
process.exit(failures === 0 && total === 24 ? 0 : 1);
