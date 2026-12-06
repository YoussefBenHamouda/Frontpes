/**
 * Level 5 of the 3D grid map: one sector rendered as an architectural street
 * diorama (InstancedMesh only, disposed on exit).
 * ---------------------------------------------------------------------------
 *   Base      neighbourhood plinth, a soft apron fading back into the plateau,
 *             parcels with boundaries, asphalt roads, raised sidewalks, lane
 *             marks and crosswalks at the entry spine.
 *   Buildings driven by the sector archetype (tiers.ts):
 *             urban_dense       multi-storey blocks, parapets, rooftop AC and
 *                               solar water heaters, shop fronts
 *             coastal_suburban  whitewashed villas, blue accents, slate caps,
 *                               rooftop PV arrays, garden trees
 *             interior_rural    low houses with courtyard walls, olive trees,
 *                               field strips on vacant parcels
 *             saharan_oasis     stepped ochre courtyard dwellings, sand ground,
 *                               date-palm clusters
 *   Network   Poste MT/BT kiosk at the sector entry with a status beacon, LV poles
 *             with crossarms, overhead conductors and service drops carrying
 *             flow pulses (reverse flow from prosumers). Unconnected buildings
 *             get no service drop at all.
 *   States    smart_ami: crisp walls + glowing meter (+ PV glow for prosumers);
 *             legacy_electrified: muted walls, drop wire, no meter glow;
 *             unconnected: terrain-blended walls, no drop.
 * Vegetation and façade details are decorative, seeded from the ids. The
 * layout itself is the simulated street view from the data service: an
 * illustrative layout, never real parcels.
 */
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Raycaster,
} from 'three';
import type { NodeId, NodeState, SectorStreetView, StreetBuilding, StreetLot, TierStatus } from '@/types';
import { tierStatusOfNodeState } from '@/lib/tierStatus';
import type { XZ } from './mapGeo';
import type { MapPalette } from './mapTheme';

export type DioramaTone = NodeState | 'stressed';

export interface DioramaHost {
  palette(): MapPalette;
  /** Merged flow-shader tubes (the host owns the flow clock and palette). */
  flowTubes(paths: readonly { readonly points: readonly Vector3[]; readonly tone: DioramaTone; readonly smooth?: boolean }[], radius: number, dashKm: number): { object: Object3D; material: ShaderMaterial } | null;
  /** The diorama is going away: stop animating this flow material. */
  forget(material: ShaderMaterial): void;
}

export interface DioramaBounds {
  readonly center: XZ;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  /** World y of the street surface. */
  readonly topY: number;
  /** Tallest building (km). */
  readonly maxH: number;
}

const ALERT: ReadonlySet<NodeState> = new Set(['ai_anomaly', 'confirmed_fault', 'power_off', 'under_investigation']);
const M = 0.001;
const PLINTH_T = 1.4 * M;
const SIDEWALK_W = 2.4;
const SIDEWALK_H = 0.18 * M;
const POLE_H = 8.5 * M;
const POLE_STEP = 30;
const MARGIN = 16;

type Key =
  | 'asphalt'
  | 'sidewalk'
  | 'curb'
  | 'marking'
  | 'groundUrban'
  | 'groundGarden'
  | 'groundField'
  | 'groundSand'
  | 'wallUrban'
  | 'wallWhite'
  | 'wallEarth'
  | 'wallOchre'
  | 'wallLegacy'
  | 'wallOff'
  | 'accentBlue'
  | 'roofSlate'
  | 'tree'
  | 'palm'
  | 'glow'
  | 'solar'
  | 'house'
  | 'highLoad'
  | 'dimEdge'
  | NodeState;

interface Tint {
  readonly key: Key;
  readonly mix?: Key;
  readonly t?: number;
}

function resolve(p: MapPalette, key: Key): string {
  if (key === 'glow' || key === 'solar' || key === 'house' || key === 'highLoad' || key === 'dimEdge') return p[key];
  if (key in p.state) return p.state[key as NodeState];
  return p.street5[key as keyof MapPalette['street5']];
}

/** Decorative seed in [0, 1) from a string (FNV-1a). */
function seed(...parts: readonly (string | number)[]): number {
  let h = 2166136261;
  const s = parts.join(':');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

const tmpM = new Matrix4();
const tmpP = new Vector3();
const tmpS = new Vector3();
const tmpQ = new Quaternion();
const tmpQ2 = new Quaternion();
const tmpC = new Color();
const UP = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);

/** Collects instances of one part, then becomes one InstancedMesh. */
class Batch {
  readonly matrices: Matrix4[] = [];
  readonly tints: Tint[] = [];
  /** Building index per instance (for picking / hover tint), -1 otherwise. */
  readonly owners: number[] = [];
  mesh: InstancedMesh | null = null;

  add(pos: Vector3, quat: Quaternion, scale: Vector3, tint: Tint, owner = -1) {
    this.matrices.push(new Matrix4().compose(pos, quat, scale));
    this.tints.push(tint);
    this.owners.push(owner);
  }

  build(geometry: BufferGeometry, material: Material, group: Group): InstancedMesh | null {
    if (this.matrices.length === 0) {
      geometry.dispose();
      material.dispose();
      return null;
    }
    const mesh = new InstancedMesh(geometry, material, this.matrices.length);
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.raycast = () => undefined;
    group.add(mesh);
    this.mesh = mesh;
    return mesh;
  }
}

interface Bld {
  readonly b: StreetBuilding;
  readonly lot: StreetLot;
  readonly x: number;
  readonly z: number;
  /** Roof top (world y). */
  readonly top: number;
  readonly street: number;
}

export class StreetDiorama {
  readonly group = new Group();
  readonly sectorId: NodeId;
  private readonly host: DioramaHost;
  private readonly view: SectorStreetView;
  private readonly batches: Batch[] = [];
  private readonly fadeables: { material: Material; base: number }[] = [];
  private readonly flowMaterials: ShaderMaterial[] = [];
  private readonly blds: Bld[] = [];
  private readonly bldIndex = new Map<string, number>();
  private readonly pickMeshes: { mesh: InstancedMesh; owners: readonly number[] }[] = [];
  private bodies: Batch | null = null;
  private uppers: Batch | null = null;
  /** Roof caps: what the camera sees first, so they carry the status tint too. */
  private caps: Batch | null = null;
  private apron: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  private apronKey: Key = 'groundUrban';
  private beaconPins: InstancedMesh | null = null;
  private beaconRings: InstancedMesh | null = null;
  private beaconBase: Vector3[] = [];
  private beaconStates: NodeState[] = [];
  private readonly selectRing: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly incidentRing: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly posteTop = new Vector3();
  private posteBeacon: Mesh<IcosahedronGeometry, MeshBasicMaterial> | null = null;
  private hovered = -1;
  private selected = -1;
  private incident: { index: number; state: NodeState } | null = null;
  private fade = 0;
  private readonly bounds: DioramaBounds;

  constructor(host: DioramaHost, view: SectorStreetView, origin: XZ, baseY: number) {
    this.host = host;
    this.view = view;
    this.sectorId = view.sector.id;
    const ox = origin[0];
    const oz = origin[1];
    const bearing = ((view.lots[0]?.rotationDeg ?? 0) * Math.PI) / 180;
    const cos = Math.cos(bearing);
    const sin = Math.sin(bearing);
    /** Local metres (u along the streets, v across) → rotated east / north metres (as tiers.ts rotate()). */
    const rot = (u: number, v: number): [number, number] => [u * cos + v * sin, -u * sin + v * cos];
    const unrot = (e: number, n: number): [number, number] => [e * cos - n * sin, e * sin + n * cos];
    const world = (e: number, n: number): [number, number] => [ox + e * M, oz - n * M];
    const yaw = new Quaternion().setFromAxisAngle(UP, -bearing);
    const archetype = view.archetype;
    const connectedSector = view.sector.connectivity !== 'unconnected';

    // ---- Extent in the local frame.
    let uMin = Infinity;
    let uMax = -Infinity;
    let vMin = Infinity;
    let vMax = -Infinity;
    const grow = (u: number, v: number) => {
      uMin = Math.min(uMin, u);
      uMax = Math.max(uMax, u);
      vMin = Math.min(vMin, v);
      vMax = Math.max(vMax, v);
    };
    for (const lot of view.lots) {
      const [u, v] = unrot(lot.eastM, lot.northM);
      grow(u - lot.widthM / 2, v - lot.depthM / 2);
      grow(u + lot.widthM / 2, v + lot.depthM / 2);
    }
    for (const st of view.streets) {
      const a = unrot(st.fromM[0], st.fromM[1]);
      const b = unrot(st.toM[0], st.toM[1]);
      grow(a[0] - st.widthM, a[1] - st.widthM);
      grow(b[0] + st.widthM, b[1] + st.widthM);
    }
    const poste = unrot(view.posteM[0], view.posteM[1]);
    grow(poste[0] - 6, poste[1] - 6);
    grow(poste[0] + 6, poste[1] + 6);
    uMin -= MARGIN;
    uMax += MARGIN;
    vMin -= MARGIN;
    vMax += MARGIN;
    const top = baseY + PLINTH_T;
    const at = (u: number, v: number, y: number) => {
      const [e, n] = rot(u, v);
      const [x, z] = world(e, n);
      return tmpP.set(x, y, z);
    };

    // ---- Base plinth + apron.
    const ground: Key = archetype === 'urban_dense' ? 'groundUrban' : archetype === 'coastal_suburban' ? 'groundGarden' : archetype === 'interior_rural' ? 'groundField' : 'groundSand';
    this.apronKey = ground;
    const plinth = new Batch();
    plinth.add(at((uMin + uMax) / 2, (vMin + vMax) / 2, baseY), yaw, tmpS.set((uMax - uMin) * M, PLINTH_T, (vMax - vMin) * M), { key: ground, mix: 'curb', t: 0.25 });
    // The curb skirt tops out above the sector tile it stands on (never coplanar: no z-fighting).
    plinth.add(at((uMin + uMax) / 2, (vMin + vMax) / 2, baseY - PLINTH_T * 0.35), yaw, tmpS.set((uMax - uMin + 3) * M, PLINTH_T * 0.6, (vMax - vMin + 3) * M), { key: 'curb' });
    this.addBatch(plinth, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.95));
    const span = Math.max(uMax - uMin, vMax - vMin) * M;
    const apron = new Mesh(new PlaneGeometry(span * 1.9, span * 1.9).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    apron.position.set(at((uMin + uMax) / 2, (vMin + vMax) / 2, baseY + 0.0002).x, baseY + 0.0002, tmpP.z);
    apron.quaternion.copy(yaw);
    apron.raycast = () => undefined;
    apron.renderOrder = 1;
    this.group.add(apron);
    this.fadeables.push({ material: apron.material, base: 1 });
    this.apron = apron;

    // ---- Streets: asphalt, sidewalks, lane marks, crosswalks.
    const roads = new Batch();
    const walks = new Batch();
    const marks = new Batch();
    const streetLines: { a: [number, number]; d: [number, number]; len: number; w: number; spine: boolean }[] = [];
    for (const st of view.streets) {
      const a = unrot(st.fromM[0], st.fromM[1]);
      const b = unrot(st.toM[0], st.toM[1]);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const d: [number, number] = [(b[0] - a[0]) / Math.max(1e-6, len), (b[1] - a[1]) / Math.max(1e-6, len)];
      const spine = st.id.endsWith('_spine');
      streetLines.push({ a, d, len, w: st.widthM, spine });
      const angle = Math.atan2(d[1], d[0]);
      const q = tmpQ2.copy(yaw).multiply(tmpQ.setFromAxisAngle(UP, angle));
      const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      roads.add(at(mid[0], mid[1], top), q, tmpS.set(len * M, 0.03 * M, st.widthM * M), { key: 'asphalt' });
      for (const side of [1, -1]) {
        const off = side * (st.widthM / 2 + SIDEWALK_W / 2);
        walks.add(at(mid[0] - d[1] * off, mid[1] + d[0] * off, top), q, tmpS.set((len + (spine ? SIDEWALK_W * 2 : 0)) * M, SIDEWALK_H, SIDEWALK_W * M), { key: 'sidewalk' });
      }
      // Centre lane dashes (busier archetypes).
      if (archetype === 'urban_dense' || archetype === 'coastal_suburban') {
        for (let s = 6; s < len - 6; s += 7) marks.add(at(a[0] + d[0] * s, a[1] + d[1] * s, top + 0.031 * M), q, tmpS.set(3 * M, 0.01 * M, 0.18 * M), { key: 'marking' });
      }
    }
    // Crosswalks where each parallel street meets the entry spine.
    const spineLine = streetLines.find((line) => line.spine);
    if (spineLine !== undefined) {
      for (const line of streetLines) {
        if (line.spine) continue;
        const q = tmpQ2.copy(yaw).multiply(tmpQ.setFromAxisAngle(UP, Math.atan2(line.d[1], line.d[0])));
        const s0 = spineLine.w / 2 + 2.2;
        for (let k = 0; k < 5; k += 1) {
          const along = s0 + 0.5;
          const across = (k - 2) * (line.w / 5);
          marks.add(at(line.a[0] + line.d[0] * along - line.d[1] * across, line.a[1] + line.d[1] * along + line.d[0] * across, top + 0.031 * M), q, tmpS.set(2.6 * M, 0.01 * M, line.w * 0.11 * M), { key: 'marking' });
        }
      }
    }
    this.addBatch(roads, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.95));
    this.addBatch(walks, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.9));
    this.addBatch(marks, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.6));

    // ---- Parcels, buildings, details, vegetation.
    const parcels = new Batch();
    const parcelEdges = new Batch();
    const bodies = new Batch();
    const uppers = new Batch();
    const caps = new Batch();
    const accents = new Batch();
    const units = new Batch();
    const pv = new Batch();
    const meters = new Batch();
    const walls = new Batch();
    const crowns = new Batch();
    const trunks = new Batch();
    const palms = new Batch();
    const strips = new Batch();
    const byLot = new Map(view.buildings.map((b) => [b.lotId, b]));
    const streetOf = (u: number, v: number): number => {
      let best = 0;
      let bestD = Infinity;
      streetLines.forEach((line, i) => {
        const t = Math.max(0, Math.min(line.len, (u - line.a[0]) * line.d[0] + (v - line.a[1]) * line.d[1]));
        const dist = Math.hypot(u - (line.a[0] + line.d[0] * t), v - (line.a[1] + line.d[1] * t));
        if (dist < bestD) {
          bestD = dist;
          best = i;
        }
      });
      return best;
    };
    const [fillW, fillD]: readonly [number, number] = archetype === 'urban_dense' ? [0.88, 0.82] : archetype === 'coastal_suburban' ? [0.6, 0.56] : archetype === 'interior_rural' ? [0.5, 0.46] : [0.74, 0.7];
    const tree = (u: number, v: number, key: string, scale: number) => {
      const s = scale * (0.8 + seed(key, 'tree') * 0.5);
      trunks.add(at(u, v, top), yaw, tmpS.set(0.35 * M, 1.6 * s * M, 0.35 * M), { key: 'dimEdge' });
      crowns.add(at(u, v, top + 1.4 * s * M), yaw, tmpS.set(2.2 * s * M, 1.8 * s * M, 2.2 * s * M), { key: 'tree', mix: 'groundGarden', t: seed(key, 'tone') * 0.3 });
    };
    const palm = (u: number, v: number, key: string) => {
      const h = 6 + seed(key, 'palm-h') * 4;
      trunks.add(at(u, v, top), yaw, tmpS.set(0.32 * M, h * M, 0.32 * M), { key: 'wallEarth', mix: 'dimEdge', t: 0.4 });
      palms.add(at(u, v, top + h * M), tmpQ.setFromAxisAngle(UP, seed(key, 'palm-r') * Math.PI), tmpS.set(3.4 * M, 1.3 * M, 3.4 * M), { key: 'palm' });
    };
    let maxH = 0;
    view.lots.forEach((lot) => {
      const [u, v] = unrot(lot.eastM, lot.northM);
      const drop = unrot(lot.dropFromM[0], lot.dropFromM[1]);
      const front = Math.sign(drop[1] - v) || 1;
      const b = byLot.get(lot.id);
      const parcelKey: Key = b === undefined ? (archetype === 'urban_dense' ? 'groundUrban' : ground) : b.connectivity === 'unconnected' ? (archetype === 'saharan_oasis' ? 'groundSand' : 'groundField') : ground;
      parcelEdges.add(at(u, v, top), yaw, tmpS.set((lot.widthM - 0.6) * M, 0.05 * M, (lot.depthM - 0.6) * M), { key: 'curb' });
      parcels.add(at(u, v, top), yaw, tmpS.set((lot.widthM - 1.6) * M, 0.09 * M, (lot.depthM - 1.6) * M), { key: parcelKey, mix: 'sidewalk', t: b === undefined ? 0.18 : 0.06 });
      if (b === undefined) {
        // Vacant parcel: fields, palms, a garden or a paved forecourt.
        if (archetype === 'interior_rural') {
          for (let k = 0; k < 5; k += 1) strips.add(at(u + (k - 2) * (lot.widthM / 5.4), v, top + 0.09 * M), yaw, tmpS.set(lot.widthM / 9 * M, 0.12 * M, (lot.depthM - 4) * M), { key: k % 2 === 0 ? 'tree' : 'groundField', mix: 'groundField', t: 0.45 });
          tree(u - lot.widthM * 0.35, v + lot.depthM * 0.35, `${lot.id}a`, 0.9);
        } else if (archetype === 'saharan_oasis') {
          const n = 3 + Math.floor(seed(lot.id, 'grove') * 3);
          for (let k = 0; k < n; k += 1) palm(u + (seed(lot.id, k, 'pu') - 0.5) * lot.widthM * 0.7, v + (seed(lot.id, k, 'pv') - 0.5) * lot.depthM * 0.7, `${lot.id}${k}`);
        } else if (archetype === 'coastal_suburban') {
          tree(u - lot.widthM * 0.2, v, `${lot.id}a`, 1);
          tree(u + lot.widthM * 0.22, v - lot.depthM * 0.18, `${lot.id}b`, 0.8);
        } else if (seed(lot.id, 'plaza') < 0.5) tree(u, v, `${lot.id}a`, 0.8);
        return;
      }
      // ---- Building.
      const index = this.blds.length;
      const bw = lot.widthM * fillW;
      const bd = lot.depthM * fillD;
      const setback = (lot.depthM - bd) / 2;
      const bv = v + front * setback * (archetype === 'urban_dense' ? 0.5 : 0.35);
      const floorH = b.kind === 'commercial' ? 3.8 : b.kind === 'residential_tower' ? 3.0 : 3.1;
      const h = archetype === 'saharan_oasis' ? 3.4 : Math.max(3, b.floors * floorH);
      const wall: Key = b.connectivity === 'unconnected' ? 'wallOff' : archetype === 'urban_dense' ? 'wallUrban' : archetype === 'coastal_suburban' ? 'wallWhite' : archetype === 'interior_rural' ? 'wallEarth' : 'wallOchre';
      const wallTint: Tint = b.connectivity === 'legacy_electrified' ? { key: wall, mix: 'wallLegacy', t: 0.62 } : b.connectivity === 'unconnected' ? { key: 'wallOff', mix: parcelKey, t: 0.35 } : { key: wall };
      bodies.add(at(u, bv, top), yaw, tmpS.set(bw * M, h * M, bd * M), wallTint, index);
      let roof = h;
      if (archetype === 'saharan_oasis') {
        // Stepped courtyard dwelling: an upper room set back over the courtyard block.
        const upH = b.floors > 1 || seed(b.id, 'step') < 0.6 ? 2.8 : 0;
        if (upH > 0) {
          uppers.add(at(u - bw * 0.18, bv - front * bd * 0.16, top + h * M), yaw, tmpS.set(bw * 0.52 * M, upH * M, bd * 0.5 * M), wallTint, index);
          roof = h + upH;
        }
        caps.add(at(u, bv, top + h * M), yaw, tmpS.set((bw + 0.3) * M, 0.45 * M, (bd + 0.3) * M), { key: wall, mix: 'dimEdge', t: 0.18 }, index);
      } else {
        const capKey: Key = archetype === 'coastal_suburban' ? 'roofSlate' : archetype === 'urban_dense' ? 'curb' : 'wallEarth';
        caps.add(at(u, bv, top + h * M), yaw, tmpS.set((bw + 0.35) * M, 0.7 * M, (bd + 0.35) * M), { key: capKey, mix: wall, t: archetype === 'interior_rural' ? 0.2 : 0 }, index);
      }
      if (archetype === 'urban_dense' && (b.kind === 'commercial' || b.kind === 'residential_block' || b.kind === 'residential_tower')) {
        // Shop front band on the street side.
        accents.add(at(u, bv + front * (bd / 2), top), yaw, tmpS.set(bw * 0.92 * M, 3.4 * M, 0.5 * M), { key: 'roofSlate', mix: 'accentBlue', t: b.kind === 'commercial' ? 0.35 : 0 });
      }
      if (archetype === 'coastal_suburban') {
        // Blue door and shutters on the façade.
        accents.add(at(u - bw * 0.18, bv + front * (bd / 2), top), yaw, tmpS.set(1.3 * M, 2.3 * M, 0.3 * M), { key: 'accentBlue' });
        accents.add(at(u + bw * 0.22, bv + front * (bd / 2), top + 1.1 * M), yaw, tmpS.set(1.6 * M, 1.2 * M, 0.3 * M), { key: 'accentBlue' });
        tree(u + (seed(b.id, 'ty') - 0.5) * lot.widthM * 0.6, v - front * (lot.depthM / 2 - 3), `${b.id}t`, 0.9);
      }
      if (archetype === 'interior_rural') {
        // Courtyard walls around the parcel (gap on the street side).
        const wh = 1.8 * M;
        const wt = 0.35 * M;
        walls.add(at(u, v - front * (lot.depthM / 2 - 1.1), top), yaw, tmpS.set((lot.widthM - 2.2) * M, wh, wt), { key: 'wallEarth', mix: 'curb', t: 0.25 });
        for (const side of [-1, 1]) walls.add(at(u + side * (lot.widthM / 2 - 1.1), v, top), yaw, tmpS.set(wt, wh, (lot.depthM - 2.2) * M), { key: 'wallEarth', mix: 'curb', t: 0.25 });
        tree(u + lot.widthM * 0.3, v - front * lot.depthM * 0.3, `${b.id}o`, 0.75);
        if (seed(b.id, 'olive2') < 0.6) tree(u - lot.widthM * 0.32, v - front * lot.depthM * 0.28, `${b.id}p`, 0.7);
      }
      if (archetype === 'saharan_oasis' && seed(b.id, 'palm') < 0.7) palm(u + lot.widthM * 0.36, v - front * lot.depthM * 0.32, `${b.id}p`);
      // Rooftop equipment: AC units and solar water heaters (urban and coastal roofs).
      if (archetype === 'urban_dense' || (archetype === 'coastal_suburban' && seed(b.id, 'swh') < 0.5)) {
        const count = archetype === 'urban_dense' ? 1 + Math.floor(seed(b.id, 'ac') * 3) : 1;
        for (let k = 0; k < count; k += 1) units.add(at(u + (k - (count - 1) / 2) * 2.4, bv - front * bd * 0.28, top + (roof + 0.7) * M), yaw, tmpS.set(1.4 * M, 0.9 * M, 1.0 * M), { key: 'house', mix: 'curb', t: 0.3 });
        if (seed(b.id, 'heater') < 0.55) units.add(at(u + bw * 0.3, bv + front * bd * 0.15, top + (roof + 0.7) * M), yaw, tmpS.set(1.0 * M, 1.3 * M, 1.8 * M), { key: 'roofSlate', mix: 'solar', t: 0.5 });
      }
      // Rooftop PV (tilted rows; glows on live prosumers).
      if (b.pvKwp !== null) {
        const rows = Math.max(1, Math.min(6, Math.round(b.pvKwp / 3)));
        const tilt = tmpQ2.copy(yaw).multiply(tmpQ.setFromAxisAngle(X_AXIS, -front * 0.42));
        const rowW = Math.min(bw * 0.8, 9);
        for (let k = 0; k < rows; k += 1) {
          const rv = bv + (k - (rows - 1) / 2) * Math.min(2.1, (bd * 0.75) / rows);
          pv.add(at(u - bw * 0.05, rv, top + (roof + 0.75) * M), tilt, tmpS.set(rowW * M, 0.08 * M, 1.5 * M), { key: 'solar', mix: b.state === 'prosumer_exporting' ? 'glow' : 'solar', t: b.state === 'prosumer_exporting' ? 0.28 : 0 });
        }
      }
      // Smart meter glow on the street façade (AMI only).
      const meterY = Math.min(1.4, h * 0.5);
      if (b.connectivity === 'smart_ami') meters.add(at(u + bw * 0.38, bv + front * (bd / 2 + 0.2), top + meterY * M), yaw, tmpS.set(0.6 * M, 0.75 * M, 0.3 * M), { key: 'glow' });
      const [wx, wz] = world(...rot(u, bv));
      this.blds.push({ b, lot, x: wx, z: wz, top: top + (roof + 0.8) * M, street: streetOf(u, drop[1] + (drop[1] - v) * 0.01) });
      this.bldIndex.set(b.id, index);
      maxH = Math.max(maxH, roof);
    });
    // Context vegetation around the plinth edge.
    const edgeCount = archetype === 'saharan_oasis' ? 16 : archetype === 'urban_dense' ? 6 : 10;
    for (let k = 0; k < edgeCount; k += 1) {
      const t = seed(view.sector.id, k, 'edge');
      const sideIdx = Math.floor(seed(view.sector.id, k, 'side') * 4);
      const eu = sideIdx < 2 ? uMin + t * (uMax - uMin) : sideIdx === 2 ? uMin + 4 : uMax - 4;
      const ev = sideIdx === 0 ? vMin + 4 : sideIdx === 1 ? vMax - 4 : vMin + t * (vMax - vMin);
      if (archetype === 'saharan_oasis') palm(eu, ev, `${view.sector.id}e${k}`);
      else tree(eu, ev, `${view.sector.id}e${k}`, archetype === 'urban_dense' ? 0.8 : 1);
    }

    this.addBatch(parcelEdges, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.95));
    this.addBatch(parcels, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.95));
    this.addBatch(strips, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(1));
    this.bodies = bodies;
    this.uppers = uppers;
    this.caps = caps;
    this.addBatch(bodies, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.82), true);
    this.addBatch(uppers, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.82), true);
    this.addBatch(caps, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.85));
    this.addBatch(accents, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.6));
    this.addBatch(units, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.5, 0.3));
    this.addBatch(pv, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.3, 0.55));
    this.addBatch(meters, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshBasicMaterial());
    this.addBatch(walls, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.95));
    this.addBatch(trunks, new CylinderGeometry(0.5, 0.6, 1, 6).translate(0, 0.5, 0), this.standard(0.9));
    this.addBatch(crowns, new IcosahedronGeometry(0.5, 0).translate(0, 0.5, 0), this.standard(0.85));
    this.addBatch(palms, new ConeGeometry(0.5, 1, 7).rotateX(Math.PI).translate(0, 0.5, 0), this.standard(0.8));

    // ---- Network: Poste MT/BT, poles, conductors, service drops.
    const kiosk = new Batch();
    const poles = new Batch();
    const arms = new Batch();
    const posteTop = top + 3.1 * M;
    if (connectedSector) {
      const [pu, pv2] = poste;
      kiosk.add(at(pu, pv2, top), yaw, tmpS.set(9 * M, 0.25 * M, 7 * M), { key: 'curb' });
      kiosk.add(at(pu, pv2, top + 0.25 * M), yaw, tmpS.set(4.2 * M, 2.6 * M, 3.2 * M), { key: 'sidewalk', mix: 'house', t: 0.3 });
      kiosk.add(at(pu, pv2, top + 2.85 * M), yaw, tmpS.set(4.8 * M, 0.3 * M, 3.8 * M), { key: 'roofSlate' });
      kiosk.add(at(pu + 0.8, pv2 + 1.62, top + 0.25 * M), yaw, tmpS.set(1.4 * M, 2.0 * M, 0.08 * M), { key: 'accentBlue', mix: 'roofSlate', t: 0.4 });
      // Fence posts around the compound.
      for (let k = 0; k < 8; k += 1) {
        const a = (k / 8) * Math.PI * 2;
        kiosk.add(at(pu + Math.cos(a) * 4.3, pv2 + Math.sin(a) * 3.3, top + 0.25 * M), yaw, tmpS.set(0.15 * M, 1.6 * M, 0.15 * M), { key: 'dimEdge' });
      }
      const pt = at(pu, pv2, 0);
      this.posteTop.set(pt.x, posteTop + 1.2 * M, pt.z);
      const beacon = new Mesh(new IcosahedronGeometry(0.55 * M, 1), new MeshBasicMaterial({ transparent: true }));
      beacon.position.set(this.posteTop.x, posteTop + 0.6 * M, this.posteTop.z);
      beacon.raycast = () => undefined;
      this.group.add(beacon);
      this.fadeables.push({ material: beacon.material, base: 1 });
      this.posteBeacon = beacon;

      // Poles along every street (one side), their tops carry the conductors.
      const poleTops: Vector3[][] = [];
      streetLines.forEach((line) => {
        const off = line.w / 2 + SIDEWALK_W * 0.7;
        const tops: Vector3[] = [];
        const steps = Math.max(1, Math.round(line.len / POLE_STEP));
        const q = tmpQ2.copy(yaw).multiply(tmpQ.setFromAxisAngle(UP, Math.atan2(line.d[1], line.d[0]) + Math.PI / 2));
        for (let k = 0; k <= steps; k += 1) {
          const s = (k / steps) * line.len;
          const pu2 = line.a[0] + line.d[0] * s - line.d[1] * off;
          const pv3 = line.a[1] + line.d[1] * s + line.d[0] * off;
          poles.add(at(pu2, pv3, top), yaw, tmpS.set(0.22 * M, POLE_H, 0.22 * M), { key: 'dimEdge', mix: 'curb', t: 0.25 });
          arms.add(at(pu2, pv3, top + POLE_H - 0.5 * M), q, tmpS.set(1.8 * M, 0.14 * M, 0.14 * M), { key: 'dimEdge' });
          tops.push(at(pu2, pv3, top + POLE_H - 0.4 * M).clone());
        }
        poleTops.push(tops);
      });
      const posteOut = new Vector3(this.posteTop.x, posteTop, this.posteTop.z);
      const faultStreets = new Set(this.blds.filter((x) => ALERT.has(x.b.state)).map((x) => x.street));
      const stressed: DioramaTone = view.sector.transformer.loadPct >= 85 ? 'stressed' : 'normal';
      const paths: { points: Vector3[]; tone: DioramaTone }[] = [];
      const spineIdx = streetLines.findIndex((line) => line.spine);
      const spineTops = spineIdx === -1 ? null : poleTops[spineIdx];
      const nearest = (list: readonly Vector3[], p: Vector3) => list.reduce((best, q2) => (q2.distanceTo(p) < best.distanceTo(p) ? q2 : best), list[0] ?? p);
      if (spineTops !== null && spineTops !== undefined && spineTops.length > 0) {
        const hub = nearest(spineTops, posteOut);
        const k = spineTops.indexOf(hub);
        paths.push({ points: [posteOut, ...spineTops.slice(k)], tone: stressed });
        paths.push({ points: [hub, ...spineTops.slice(0, k + 1).reverse()], tone: stressed });
      }
      poleTops.forEach((tops, i) => {
        if (i === spineIdx || tops.length === 0) return;
        const first = tops[0];
        const start = spineTops !== null && spineTops !== undefined && spineTops.length > 0 && first !== undefined ? nearest(spineTops, first) : posteOut;
        paths.push({ points: [start, ...tops], tone: faultStreets.has(i) ? 'confirmed_fault' : stressed });
      });
      const lines = paths.filter((p) => p.points.length >= 2);
      const conductors = this.host.flowTubes(lines, 0.11 * M, 0.024);
      if (conductors !== null) this.addFlow(conductors);
      // Service drops: nearest pole on the building's street → meter / façade (none when unconnected).
      const drops: { points: Vector3[]; tone: DioramaTone; smooth: boolean }[] = [];
      for (const x of this.blds) {
        if (x.b.connectivity === 'unconnected') continue;
        const tops = poleTops[x.street] ?? [];
        const [u, v] = unrot(x.lot.eastM, x.lot.northM);
        const drop = unrot(x.lot.dropFromM[0], x.lot.dropFromM[1]);
        const front = Math.sign(drop[1] - v) || 1;
        const end = at(u + x.lot.widthM * fillW * 0.38, v + front * (x.lot.depthM * fillD / 2 - 1), top + 2.8 * M).clone();
        const from = nearest(tops, end);
        const mid = from.clone().lerp(end, 0.5);
        mid.y -= 0.9 * M;
        const tone: DioramaTone = ALERT.has(x.b.state) ? x.b.state : x.b.state === 'prosumer_exporting' ? 'prosumer_exporting' : 'normal';
        // Prosumers push power back: the pulses run from the house to the pole.
        drops.push({ points: x.b.state === 'prosumer_exporting' ? [end, mid, from] : [from, mid, end], tone, smooth: true });
      }
      const dropMesh = this.host.flowTubes(drops, 0.06 * M, 0.012);
      if (dropMesh !== null) this.addFlow(dropMesh);
    } else {
      this.posteTop.set(Number.NaN, Number.NaN, Number.NaN);
    }
    this.addBatch(kiosk, new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.standard(0.6, 0.2));
    this.addBatch(poles, new CylinderGeometry(0.5, 0.6, 1, 6).translate(0, 0.5, 0), this.standard(0.6, 0.3));
    this.addBatch(arms, new BoxGeometry(1, 1, 1), this.standard(0.6, 0.3));

    // ---- Selection / incident rings, beacons.
    this.selectRing = new Mesh(new RingGeometry(0.78, 1, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.incidentRing = new Mesh(new RingGeometry(0.7, 1, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    for (const ring of [this.selectRing, this.incidentRing]) {
      ring.visible = false;
      ring.raycast = () => undefined;
      ring.renderOrder = 3;
      this.group.add(ring);
    }

    const corners = [
      [uMin, vMin],
      [uMax, vMin],
      [uMin, vMax],
      [uMax, vMax],
    ].map(([u, v]) => world(...rot(u ?? 0, v ?? 0)));
    const xs = corners.map((c) => c[0]);
    const zs = corners.map((c) => c[1]);
    const cu = (uMin + uMax) / 2;
    const cv = (vMin + vMax) / 2;
    this.bounds = { center: world(...rot(cu, cv)), minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), topY: top, maxH: maxH * M };
    // Beacons animate against the bounds, so they are built once the bounds exist.
    this.rebuildBeacons();
    this.applyPalette();
    this.setFade(0);
  }

  /* ------------------------------------------------------------- Build helpers */
  private standard(roughness: number, metalness = 0.02): MeshStandardMaterial {
    return new MeshStandardMaterial({ roughness, metalness });
  }

  private addBatch(batch: Batch, geometry: BufferGeometry, material: Material, pickable = false) {
    const mesh = batch.build(geometry, material, this.group);
    if (mesh === null) return;
    this.batches.push(batch);
    material.transparent = true;
    this.fadeables.push({ material, base: 1 });
    if (pickable) {
      mesh.raycast = InstancedMesh.prototype.raycast;
      mesh.computeBoundingSphere();
      this.pickMeshes.push({ mesh, owners: batch.owners });
    }
  }

  private addFlow(flow: { object: Object3D; material: ShaderMaterial }) {
    this.group.add(flow.object);
    flow.material.transparent = true;
    this.flowMaterials.push(flow.material);
    this.fadeables.push({ material: flow.material, base: 1 });
  }

  private rebuildBeacons() {
    for (const mesh of [this.beaconPins, this.beaconRings]) {
      if (mesh === null) continue;
      this.group.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as Material).dispose();
      const i = this.fadeables.findIndex((f) => f.material === mesh.material);
      if (i !== -1) this.fadeables.splice(i, 1);
    }
    this.beaconPins = null;
    this.beaconRings = null;
    const points = this.blds.flatMap((x, i) => {
      const state = this.incident?.index === i ? this.incident.state : x.b.state;
      return ALERT.has(state) || this.incident?.index === i ? [{ p: new Vector3(x.x, x.top, x.z), state }] : [];
    });
    this.beaconBase = points.map((q) => q.p);
    this.beaconStates = points.map((q) => q.state);
    if (points.length === 0) return;
    const pins = new InstancedMesh(new OctahedronGeometry(1.1 * M, 0), new MeshBasicMaterial({ transparent: true }), points.length);
    const rings = new InstancedMesh(new RingGeometry(0.62, 1, 32).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false }), points.length);
    for (const mesh of [pins, rings]) {
      mesh.raycast = () => undefined;
      mesh.renderOrder = 4;
      this.group.add(mesh);
    }
    this.fadeables.push({ material: pins.material, base: 1 });
    this.beaconPins = pins;
    this.beaconRings = rings;
    this.paintBeacons();
    this.animate(0, true);
  }

  private paintBeacons() {
    const p = this.host.palette();
    this.beaconStates.forEach((state, i) => {
      tmpC.set(p.state[state]);
      this.beaconPins?.setColorAt(i, tmpC);
      this.beaconRings?.setColorAt(i, tmpC);
    });
    for (const mesh of [this.beaconPins, this.beaconRings]) if (mesh?.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private apronTexture(color: string): CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx !== null) {
      const gradient = ctx.createRadialGradient(64, 64, 18, 64, 64, 64);
      gradient.addColorStop(0, color);
      gradient.addColorStop(0.55, color);
      gradient.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }

  /* ------------------------------------------------------------- Colours */
  applyPalette() {
    const p = this.host.palette();
    const mixC = new Color();
    for (const batch of this.batches) {
      const mesh = batch.mesh;
      if (mesh === null) continue;
      batch.tints.forEach((tint, i) => {
        tmpC.set(resolve(p, tint.key));
        if (tint.mix !== undefined && (tint.t ?? 0) > 0) tmpC.lerp(mixC.set(resolve(p, tint.mix)), tint.t ?? 0);
        const owner = batch.owners[i] ?? -1;
        if (owner !== -1 && (batch === this.bodies || batch === this.uppers || batch === this.caps)) {
          const x = this.blds[owner];
          const state = this.incident?.index === owner ? this.incident.state : x?.b.state;
          // Status chart on every building: metered ones show their state (red / amber / green),
          // legacy and unconnected ones their no-telemetry tone (no invented reading).
          if (x !== undefined && state !== undefined) {
            const tone: TierStatus = ALERT.has(state) || x.b.connectivity === 'smart_ami' ? tierStatusOfNodeState(state) : x.b.connectivity === 'legacy_electrified' ? 'legacy' : 'unconnected';
            tmpC.lerp(mixC.set(p.tier[tone]), tone === 'critical' || tone === 'warning' ? 0.62 : 0.48);
          }
          if (owner === this.hovered || owner === this.selected) tmpC.lerp(mixC.set(p.glow), 0.22);
        }
        mesh.setColorAt(i, tmpC);
      });
      if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
      const material = mesh.material as Material;
      if (material instanceof MeshStandardMaterial) material.color.setRGB(1, 1, 1);
      if (material instanceof MeshBasicMaterial) material.color.setRGB(1, 1, 1);
    }
    if (this.apron !== null) {
      this.apron.material.map?.dispose();
      this.apron.material.map = this.apronTexture(resolve(p, this.apronKey));
      this.apron.material.needsUpdate = true;
    }
    if (this.posteBeacon !== null) {
      // Kiosk (MT/BT post) halo = the sector's operational status, as on the L4 tile.
      this.posteBeacon.material.color.set(p.tier[this.view.sector.status]);
    }
    this.selectRing.material.color.set(p.glow);
    if (this.incident !== null) this.incidentRing.material.color.set(p.state[this.incident.state]);
    this.paintBeacons();
  }

  /* ------------------------------------------------------------- State */
  setFade(fade: number) {
    this.fade = fade;
    this.group.visible = fade > 0.01;
    for (const f of this.fadeables) {
      if (f.material instanceof ShaderMaterial) {
        const u = f.material.uniforms.uOpacity;
        if (u !== undefined) u.value = f.base * fade;
      } else f.material.opacity = f.base * fade;
    }
  }

  setHover(buildingId: NodeId | null) {
    const index = buildingId === null ? -1 : (this.bldIndex.get(buildingId) ?? -1);
    if (index === this.hovered) return;
    this.hovered = index;
    this.applyPalette();
  }

  setSelected(buildingId: NodeId | null) {
    const index = buildingId === null ? -1 : (this.bldIndex.get(buildingId) ?? -1);
    this.selected = index;
    const x = this.blds[index];
    this.selectRing.visible = x !== undefined;
    if (x !== undefined) {
      this.selectRing.position.set(x.x, this.bounds.topY + 0.25 * M, x.z);
      this.selectRing.scale.setScalar(Math.max(x.lot.widthM, x.lot.depthM) * 0.62 * M);
    }
    this.applyPalette();
  }

  /** The building that stands in for an incident's home: beacon + ring in the incident state colour. */
  setIncident(buildingId: NodeId | null, state: NodeState) {
    const index = buildingId === null ? -1 : (this.bldIndex.get(buildingId) ?? -1);
    this.incident = index === -1 ? null : { index, state };
    const x = this.blds[index];
    this.incidentRing.visible = x !== undefined;
    if (x !== undefined) {
      this.incidentRing.position.set(x.x, this.bounds.topY + 0.3 * M, x.z);
      this.incidentRing.scale.setScalar(Math.max(x.lot.widthM, x.lot.depthM) * 0.85 * M);
    }
    this.rebuildBeacons();
    this.applyPalette();
  }

  /** Beacons bob, rings expand and fade. */
  animate(time: number, reduced: boolean) {
    const phase = reduced ? 0.35 : (time % 1.8) / 1.8;
    const bob = reduced ? 0 : Math.sin(time * 3) * 0.6 * M;
    tmpQ.setFromAxisAngle(UP, time * 1.2);
    this.beaconBase.forEach((base, i) => {
      tmpM.compose(tmpP.set(base.x, base.y + 2.4 * M + bob, base.z), tmpQ, tmpS.set(1, 1.6, 1));
      this.beaconPins?.setMatrixAt(i, tmpM);
      const s = (4 + phase * 9) * M;
      tmpM.compose(tmpP.set(base.x, this.bounds.topY + 0.3 * M, base.z), tmpQ2.identity(), tmpS.set(s, s, s));
      this.beaconRings?.setMatrixAt(i, tmpM);
    });
    if (this.beaconPins !== null) this.beaconPins.instanceMatrix.needsUpdate = true;
    if (this.beaconRings !== null) {
      this.beaconRings.instanceMatrix.needsUpdate = true;
      (this.beaconRings.material as MeshBasicMaterial).opacity = 0.75 * (1 - phase) * this.fade;
    }
    const pulse = reduced ? 0.8 : 0.55 + 0.45 * Math.sin(time * 4);
    this.incidentRing.material.opacity = pulse * this.fade;
    this.selectRing.material.opacity = 0.9 * this.fade;
    if (this.posteBeacon !== null) this.posteBeacon.scale.setScalar(reduced ? 1 : 0.85 + 0.25 * Math.sin(time * 2.4));
  }

  /* ------------------------------------------------------------- Queries */
  getBounds(): DioramaBounds {
    return this.bounds;
  }

  pick(raycaster: Raycaster): NodeId | null {
    const hit = raycaster.intersectObjects(
      this.pickMeshes.map((p) => p.mesh),
      false,
    )[0];
    if (hit?.instanceId === undefined) return null;
    const entry = this.pickMeshes.find((p) => p.mesh === hit.object);
    const owner = entry?.owners[hit.instanceId] ?? -1;
    return this.blds[owner]?.b.id ?? null;
  }

  /** Label anchors: the poste roof beacon, or a building's roof. */
  anchor(kind: 'poste' | 'building', id: NodeId, out: Vector3): boolean {
    if (kind === 'poste') {
      if (id !== this.sectorId || Number.isNaN(this.posteTop.x)) return false;
      out.copy(this.posteTop);
      return true;
    }
    const x = this.blds[this.bldIndex.get(id) ?? -1];
    if (x === undefined) return false;
    out.set(x.x, x.top + 2 * M, x.z);
    return true;
  }

  dispose() {
    for (const material of this.flowMaterials) this.host.forget(material);
    this.group.traverse((child) => {
      const mesh = child as Partial<Mesh>;
      mesh.geometry?.dispose();
      const material = mesh.material as Material | Material[] | undefined;
      for (const m of material === undefined ? [] : Array.isArray(material) ? material : [material]) {
        (m as Partial<MeshBasicMaterial>).map?.dispose();
        m.dispose();
      }
    });
    this.group.removeFromParent();
    this.group.clear();
  }
}
