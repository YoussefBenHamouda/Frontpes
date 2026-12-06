/**
 * Drill-down layers of the 3D map (levels 3–5), built lazily from the tiered
 * service calls and disposed when the camera leaves them:
 *   L3  delegation tiles inside the governorate polygon, coloured by grid connectivity
 *   L4  sector tiles + MT/BT posts + MV feeders inside one delegation
 *   L5  street patch of one sector (InstancedMesh): roads, plots, buildings, PV, poles,
 *       conductors, service drops (none for unconnected lots) and incident beacons
 * Everything is simulated demo data on an illustrative layout (no real parcels).
 * World space follows mapGeo: 1 unit = 1 km, +x east, -z north, +y up.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Object3D,
  Quaternion,
  RingGeometry,
  Shape,
  ShaderMaterial,
  Vector3,
  type Raycaster,
} from 'three';
import type { ConnectivityStatus, DelegationDetail, GovernorateDetail, NodeId, NodeState, SectorStreetView } from '@/types';
import { GOVERNORATES, type XZ } from './mapGeo';
import type { TierLevel, TierTarget } from './mapMeta';
import type { MapPalette } from './mapTheme';
import { partition, ringBounds, seedFromAnchor, signedArea, type Cell } from './tierGeo';

/** Delegation tile thickness above the plateau and sector tile thickness above that (km). */
export const DEL_TILE_H = 0.28;
export const SEC_TILE_H = 0.07;
const ALERT: ReadonlySet<NodeState> = new Set(['ai_anomaly', 'confirmed_fault', 'power_off', 'under_investigation']);
const FLOOR_H = 0.0031;
const POLE_H = 0.0085;
const POLE_STEP = 0.034;

export type TierFlowTone = NodeState | 'stressed';

export interface TierHost {
  readonly group: Group;
  palette(): MapPalette;
  topOf(gov: number): number;
  /** Flow-shader tube along `points` (host owns the shared flow materials and clock). */
  flowTube(points: readonly Vector3[], radius: number, tone: TierFlowTone): { object: Object3D; material: ShaderMaterial } | null;
}

interface Fadeable {
  readonly material: Material;
  readonly base: number;
}

interface TileInfo {
  readonly mesh: Mesh<ExtrudeGeometry, MeshStandardMaterial>;
  readonly cell: Cell;
  readonly connectivity: ConnectivityStatus;
  /** World y of the tile's top face. */
  readonly topY: number;
}

const tmpM = new Matrix4();
const tmpP = new Vector3();
const tmpS = new Vector3();
const tmpQ = new Quaternion();
const UP = new Vector3(0, 1, 0);

function shapeOf(ring: readonly XZ[]): Shape {
  const pts = signedArea(ring) < 0 ? [...ring].reverse() : ring;
  const shape = new Shape();
  pts.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
  shape.closePath();
  return shape;
}

function tileGeometry(ring: readonly XZ[], height: number): ExtrudeGeometry {
  const geometry = new ExtrudeGeometry(shapeOf(ring), { depth: height, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

export class TierLayer {
  private readonly host: TierHost;
  private readonly root = new Group();
  private groups: { del: Group | null; sec: Group | null; street: Group | null } = { del: null, sec: null, street: null };
  private fadeables: { del: Fadeable[]; sec: Fadeable[]; street: Fadeable[] } = { del: [], sec: [], street: [] };
  private fade = { del: 0, sec: 0, street: 0 };
  private goal = { del: 0, sec: 0, street: 0 };
  private delTiles = new Map<NodeId, TileInfo>();
  private secTiles = new Map<NodeId, TileInfo>();
  private govIndex = -1;
  private hover: TierTarget | null = null;
  private selected: NodeId | null = null;
  private tileList: Mesh[] = [];

  /* Street patch. */
  private view: SectorStreetView | null = null;
  private origin: XZ = [0, 0];
  private baseY = 0;
  private bodies: InstancedMesh | null = null;
  private furniture: { roads: InstancedMesh; plots: InstancedMesh; pv: InstancedMesh; poles: InstancedMesh; wire: LineSegments; drops: LineSegments; post: Mesh } | null = null;
  private bodyIds: string[] = [];
  private bodyTops = new Map<string, Vector3>();
  private beaconPins: { mesh: InstancedMesh; base: Vector3[] } | null = null;
  private beaconRings: { mesh: InstancedMesh; base: Vector3[]; material: MeshBasicMaterial } | null = null;
  private selectRing: Mesh<RingGeometry, MeshBasicMaterial>;
  private posteTop = new Vector3();
  private time = 0;

  constructor(host: TierHost) {
    this.host = host;
    host.group.add(this.root);
    this.selectRing = new Mesh(new RingGeometry(0.7, 1, 32).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.9 }));
    this.selectRing.visible = false;
    this.selectRing.raycast = () => undefined;
    this.root.add(this.selectRing);
  }

  /* ------------------------------------------------------------- Helpers */
  private connColor(status: ConnectivityStatus): string {
    const p = this.host.palette();
    return status === 'smart_ami' ? p.connAmi : status === 'legacy_electrified' ? p.connLegacy : p.connOff;
  }

  private register(kind: 'del' | 'sec' | 'street', object: Object3D, base = 1) {
    const mat = (object as Partial<Mesh>).material as Material | Material[] | undefined;
    const mats = mat === undefined ? [] : Array.isArray(mat) ? mat : [mat];
    for (const m of mats) {
      m.transparent = true;
      if (!(m instanceof ShaderMaterial)) m.opacity = 0;
      this.fadeables[kind].push({ material: m, base });
    }
  }

  private clearGroup(kind: 'del' | 'sec' | 'street') {
    const group = this.groups[kind];
    if (group !== null) {
      this.root.remove(group);
      group.traverse((child) => {
        const mesh = child as Partial<Mesh>;
        mesh.geometry?.dispose();
        const mat = mesh.material as Material | Material[] | undefined;
        for (const m of mat === undefined ? [] : Array.isArray(mat) ? mat : [mat]) m.dispose();
      });
    }
    this.groups[kind] = null;
    this.fadeables[kind] = [];
  }

  private newGroup(kind: 'del' | 'sec' | 'street'): Group {
    this.clearGroup(kind);
    const group = new Group();
    this.groups[kind] = group;
    this.root.add(group);
    return group;
  }

  private rebuildTileList() {
    this.tileList = [...[...this.delTiles.values()].map((t) => t.mesh), ...[...this.secTiles.values()].map((t) => t.mesh)];
  }

  /* ------------------------------------------------------------- L3 */
  setGovernorate(detail: GovernorateDetail | null, gov: number, station: XZ | null) {
    this.clearGroup('del');
    this.clearGroup('sec');
    this.clearGroup('street');
    this.delTiles.clear();
    this.secTiles.clear();
    this.view = null;
    this.govIndex = gov;
    const shape = GOVERNORATES[gov];
    if (detail === null || shape === undefined) {
      this.rebuildTileList();
      return;
    }
    const group = this.newGroup('del');
    const main = shape.rings.reduce<readonly XZ[]>((a, b) => (b.length > a.length ? b : a), shape.rings[0] ?? []);
    const seeds = detail.delegations.map((d) => (d.hub === undefined ? seedFromAnchor(main, shape.label, d.anchor) : ([(d.hub.lng - 9.55) * 111.32 * Math.cos((33.9 * Math.PI) / 180), -(d.hub.lat - 33.9) * 110.574] as XZ)));
    const cells = partition(main, seeds, 0.93);
    const top = this.host.topOf(gov);
    const tubes: { points: Vector3[]; tone: TierFlowTone }[] = [];
    detail.delegations.forEach((d, i) => {
      const cell = cells[i];
      if (cell === undefined) return;
      const mesh = new Mesh(tileGeometry(cell.ring, DEL_TILE_H), new MeshStandardMaterial({ roughness: 0.8, metalness: 0.02 }));
      mesh.position.y = top;
      mesh.userData = { tier: 'delegation', id: d.id };
      group.add(mesh);
      this.register('del', mesh);
      this.delTiles.set(d.id, { mesh, cell, connectivity: d.connectivity, topY: top + DEL_TILE_H });
      if (station !== null && d.connectivity !== 'unconnected') {
        const a = new Vector3(station[0], top + DEL_TILE_H + 0.5, station[1]);
        const b = new Vector3(cell.center[0], top + DEL_TILE_H + 0.2, cell.center[1]);
        const mid = a.clone().lerp(b, 0.5);
        mid.y += 0.4 + a.distanceTo(b) * 0.05;
        tubes.push({ points: [a, mid, b], tone: d.connectivity === 'legacy_electrified' ? 'stressed' : 'normal' });
      }
    });
    for (const t of tubes) {
      const flow = this.host.flowTube(t.points, 0.2, t.tone);
      if (flow === null) continue;
      group.add(flow.object);
      this.register('del', flow.object);
    }
    this.rebuildTileList();
    this.applyPalette();
  }

  /* ------------------------------------------------------------- L4 */
  setDelegation(detail: DelegationDetail | null) {
    this.clearGroup('sec');
    this.clearGroup('street');
    this.secTiles.clear();
    this.view = null;
    const parent = detail === null ? undefined : this.delTiles.get(detail.delegation.id);
    if (detail === null || parent === undefined) {
      this.rebuildTileList();
      return;
    }
    const group = this.newGroup('sec');
    const seeds = detail.sectors.map((s) => seedFromAnchor(parent.cell.ring, parent.cell.center, s.anchor));
    const cells = partition(parent.cell.ring, seeds, 0.9);
    const base = parent.topY;
    const posts = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.4, metalness: 0.3 }), Math.max(1, detail.sectors.length));
    posts.count = detail.sectors.length;
    posts.raycast = () => undefined;
    detail.sectors.forEach((s, i) => {
      const cell = cells[i];
      if (cell === undefined) return;
      const mesh = new Mesh(tileGeometry(cell.ring, SEC_TILE_H), new MeshStandardMaterial({ roughness: 0.82, metalness: 0.02 }));
      mesh.position.y = base;
      mesh.userData = { tier: 'sector', id: s.id };
      group.add(mesh);
      this.register('sec', mesh);
      this.secTiles.set(s.id, { mesh, cell, connectivity: s.connectivity, topY: base + SEC_TILE_H });
      const size = Math.max(0.05, Math.min(0.18, cell.radius * 0.06));
      tmpM.compose(tmpP.set(cell.center[0], base + SEC_TILE_H, cell.center[1]), tmpQ.identity(), tmpS.set(size, size * 1.5, size));
      posts.setMatrixAt(i, tmpM);
      const a = new Vector3(parent.cell.center[0], base + SEC_TILE_H + size * 1.8, parent.cell.center[1]);
      const b = new Vector3(cell.center[0], base + SEC_TILE_H + size * 1.4, cell.center[1]);
      if (a.distanceTo(b) > 0.05 && s.connectivity !== 'unconnected') {
        const mid = a.clone().lerp(b, 0.5);
        mid.y += 0.05 + a.distanceTo(b) * 0.08;
        const tone: TierFlowTone = s.activeFaults > 0 ? 'ai_anomaly' : s.transformer.loadPct >= 85 ? 'stressed' : s.connectivity === 'legacy_electrified' ? 'stressed' : 'normal';
        const flow = this.host.flowTube([a, mid, b], Math.max(0.012, cell.radius * 0.012), tone);
        if (flow !== null) {
          group.add(flow.object);
          this.register('sec', flow.object);
        }
      }
    });
    posts.instanceMatrix.needsUpdate = true;
    group.add(posts);
    this.register('sec', posts);
    this.rebuildTileList();
    this.applyPalette();
  }

  /* ------------------------------------------------------------- L5 */
  setSector(view: SectorStreetView | null) {
    this.clearGroup('street');
    this.view = view;
    this.bodies = null;
    this.furniture = null;
    this.beaconPins = null;
    this.beaconRings = null;
    this.bodyIds = [];
    this.bodyTops.clear();
    const tile = view === null ? undefined : this.secTiles.get(view.sector.id);
    if (view === null || tile === undefined) return;
    const group = this.newGroup('street');
    this.origin = tile.cell.center;
    this.baseY = tile.topY;
    const ox = this.origin[0];
    const oz = this.origin[1];
    const y0 = this.baseY;
    const toW = (e: number, n: number): [number, number] => [ox + e / 1000, oz - n / 1000];

    // Roads.
    const roads = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 1 }), Math.max(1, view.streets.length));
    roads.count = view.streets.length;
    roads.raycast = () => undefined;
    view.streets.forEach((st, i) => {
      const [x1, z1] = toW(st.fromM[0], st.fromM[1]);
      const [x2, z2] = toW(st.toM[0], st.toM[1]);
      const len = Math.hypot(x2 - x1, z2 - z1);
      tmpQ.setFromAxisAngle(UP, -Math.atan2(z2 - z1, x2 - x1));
      tmpM.compose(tmpP.set((x1 + x2) / 2, y0, (z1 + z2) / 2), tmpQ, tmpS.set(len + 0.01, 0.00035, st.widthM / 1000));
      roads.setMatrixAt(i, tmpM);
    });
    group.add(roads);
    this.register('street', roads);

    // Plots (vacant plots stay visible: they are the sparse lots of rural and oasis sectors).
    const plots = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 1 }), Math.max(1, view.lots.length));
    plots.count = view.lots.length;
    plots.raycast = () => undefined;
    const byLot = new Map(view.buildings.map((b) => [b.lotId, b]));
    view.lots.forEach((lot, i) => {
      const [x, z] = toW(lot.eastM, lot.northM);
      tmpQ.setFromAxisAngle(UP, -(lot.rotationDeg * Math.PI) / 180);
      tmpM.compose(tmpP.set(x, y0, z), tmpQ, tmpS.set(lot.widthM / 1000, 0.0005, lot.depthM / 1000));
      plots.setMatrixAt(i, tmpM);
      const b = byLot.get(lot.id);
      plots.setColorAt(i, new Color(this.connColor(b === undefined ? 'unconnected' : b.connectivity)));
    });
    group.add(plots);
    this.register('street', plots, 0.55);

    // Buildings + rooftop PV.
    const n = view.buildings.length;
    const bodies = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.7, metalness: 0.05 }), Math.max(1, n));
    bodies.count = n;
    const pvMesh = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.3, metalness: 0.5 }), Math.max(1, n));
    let pvCount = 0;
    const pins: Vector3[] = [];
    const lotById = new Map(view.lots.map((l) => [l.id, l]));
    const dropPoints: number[] = [];
    view.buildings.forEach((b, i) => {
      const lot = lotById.get(b.lotId);
      if (lot === undefined) return;
      const [x, z] = toW(lot.eastM, lot.northM);
      const fill = b.kind === 'residential_tower' ? 0.58 : b.kind === 'residential_block' ? 0.74 : b.kind === 'commercial' || b.kind === 'workshop' ? 0.8 : 0.62;
      const floorH = b.kind === 'commercial' ? 0.0038 : FLOOR_H;
      const h = Math.max(0.0035, b.floors * floorH);
      tmpQ.setFromAxisAngle(UP, -(lot.rotationDeg * Math.PI) / 180);
      tmpM.compose(tmpP.set(x, y0 + 0.0005, z), tmpQ, tmpS.set((lot.widthM * fill) / 1000, h, (lot.depthM * fill) / 1000));
      bodies.setMatrixAt(i, tmpM);
      this.bodyIds[i] = b.id;
      this.bodyTops.set(b.id, new Vector3(x, y0 + 0.0005 + h, z));
      if (b.pvKwp !== null) {
        tmpM.compose(tmpP.set(x, y0 + 0.0005 + h, z), tmpQ, tmpS.set((lot.widthM * fill * 0.6) / 1000, 0.0007, (lot.depthM * fill * 0.55) / 1000));
        pvMesh.setMatrixAt(pvCount, tmpM);
        pvCount += 1;
      }
      if (ALERT.has(b.state)) pins.push(new Vector3(x, y0 + 0.0005 + h + 0.004, z));
      if (b.connectivity !== 'unconnected') {
        const [dx, dz] = toW(lot.dropFromM[0], lot.dropFromM[1]);
        dropPoints.push(dx, y0 + POLE_H, dz, x, y0 + 0.0005 + h * 0.85, z);
      }
    });
    bodies.instanceMatrix.needsUpdate = true;
    pvMesh.count = pvCount;
    pvMesh.raycast = () => undefined;
    group.add(bodies, pvMesh);
    this.register('street', bodies);
    this.register('street', pvMesh);
    this.bodies = bodies;

    // Poles, conductors (every street), service drops (connected buildings only).
    const poleSites: [number, number][] = [];
    const wire: number[] = [];
    for (const st of view.streets) {
      const [x1, z1] = toW(st.fromM[0], st.fromM[1]);
      const [x2, z2] = toW(st.toM[0], st.toM[1]);
      const len = Math.hypot(x2 - x1, z2 - z1);
      const steps = Math.max(1, Math.round(len / POLE_STEP));
      for (let k = 0; k <= steps; k += 1) poleSites.push([x1 + ((x2 - x1) * k) / steps, z1 + ((z2 - z1) * k) / steps]);
      wire.push(x1, y0 + POLE_H, z1, x2, y0 + POLE_H, z2);
    }
    const poles = new InstancedMesh(new CylinderGeometry(0.0007, 0.0009, 1, 6).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.6, metalness: 0.3 }), Math.max(1, poleSites.length));
    poles.count = poleSites.length;
    poles.raycast = () => undefined;
    poleSites.forEach(([x, z], i) => {
      tmpM.compose(tmpP.set(x, y0, z), tmpQ.identity(), tmpS.set(1, POLE_H, 1));
      poles.setMatrixAt(i, tmpM);
    });
    group.add(poles);
    this.register('street', poles);
    const lineGeo = (pts: number[]) => new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
    const lines = new LineSegments(lineGeo(wire), new LineBasicMaterial({ transparent: true }));
    lines.raycast = () => undefined;
    const drops = new LineSegments(lineGeo(dropPoints), new LineBasicMaterial({ transparent: true }));
    drops.raycast = () => undefined;
    group.add(lines, drops);
    this.register('street', lines);
    this.register('street', drops);

    // Transformer (MT/BT post) at the sector centre; its top anchors the transformer pill.
    const kva = view.sector.transformer.ratingKva;
    const tw = 0.006 + Math.min(0.01, kva / 80_000);
    const post = new Mesh(new BoxGeometry(tw, 0.011, tw).translate(0, 0.0055, 0), new MeshStandardMaterial({ roughness: 0.4, metalness: 0.35 }));
    post.position.set(ox, y0, oz);
    post.raycast = () => undefined;
    group.add(post);
    this.register('street', post);
    this.posteTop.set(ox, y0 + 0.011, oz);
    this.furniture = { roads, plots, pv: pvMesh, poles, wire: lines, drops, post };

    // Incident beacons.
    if (pins.length > 0) {
      const pin = new InstancedMesh(new OctahedronGeometry(0.0022), new MeshBasicMaterial({ transparent: true }), pins.length);
      pin.raycast = () => undefined;
      const ring = new InstancedMesh(new RingGeometry(0.6, 1, 28).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false }), pins.length);
      ring.raycast = () => undefined;
      pins.forEach((p, i) => {
        tmpM.compose(p, tmpQ.identity(), tmpS.set(1, 1.4, 1));
        pin.setMatrixAt(i, tmpM);
      });
      group.add(pin, ring);
      this.register('street', pin);
      this.beaconPins = { mesh: pin, base: pins };
      this.beaconRings = { mesh: ring, base: pins.map((p) => p.clone().setY(y0 + 0.001)), material: ring.material };
      this.fadeables.street.push({ material: ring.material, base: 0 });
    }
    this.applyPalette();
    this.setSelected(this.selected);
  }

  /* ------------------------------------------------------------- State */
  setLevel(level: TierLevel) {
    this.goal.del = level === 3 ? 1 : level === 4 ? 0.3 : 0;
    this.goal.sec = level === 4 ? 1 : level === 5 ? 0.28 : 0;
    this.goal.street = level === 5 ? 1 : 0;
  }

  setHover(target: TierTarget | null) {
    this.hover = target;
    this.applyPalette();
  }

  setSelected(buildingId: NodeId | null) {
    this.selected = buildingId;
    const top = buildingId === null ? undefined : this.bodyTops.get(buildingId);
    this.selectRing.visible = top !== undefined;
    if (top === undefined) return;
    this.selectRing.position.set(top.x, this.baseY + 0.0012, top.z);
    this.selectRing.scale.setScalar(0.02);
  }

  /** Palette → colours (tiles, street furniture); hover and incident tints are applied here too. */
  applyPalette() {
    const p = this.host.palette();
    const paint = (tiles: Map<NodeId, TileInfo>, kind: 'delegation' | 'sector') => {
      for (const [id, tile] of tiles) {
        const c = new Color(this.connColor(tile.connectivity));
        const hovered = this.hover?.kind === kind && this.hover.id === id;
        tile.mesh.material.color.copy(c);
        tile.mesh.material.emissive.set(hovered ? p.glow : p.dimEdge);
        tile.mesh.material.emissiveIntensity = hovered ? 0.35 : 0.04;
      }
    };
    paint(this.delTiles, 'delegation');
    paint(this.secTiles, 'sector');
    const view = this.view;
    const f = this.furniture;
    if (view !== null && f !== null && this.bodies !== null) {
      view.buildings.forEach((b, i) => {
        const color = new Color(this.connColor(b.connectivity));
        if (b.connectivity === 'smart_ami') color.lerp(new Color(p.house), 0.45);
        if (ALERT.has(b.state)) color.lerp(new Color(p.state[b.state]), 0.65);
        this.bodies?.setColorAt(i, color);
      });
      if (this.bodies.instanceColor !== null) this.bodies.instanceColor.needsUpdate = true;
      const byLot = new Map(view.buildings.map((b) => [b.lotId, b]));
      view.lots.forEach((lot, i) => {
        const b = byLot.get(lot.id);
        f.plots.setColorAt(i, new Color(this.connColor(b === undefined ? 'unconnected' : b.connectivity)));
      });
      if (f.plots.instanceColor !== null) f.plots.instanceColor.needsUpdate = true;
      (f.plots.material as MeshStandardMaterial).color.setRGB(1, 1, 1);
      (f.roads.material as MeshStandardMaterial).color.set(p.street);
      (f.pv.material as MeshStandardMaterial).color.set(p.solar);
      (f.poles.material as MeshStandardMaterial).color.set(p.dimEdge);
      (f.post.material as MeshStandardMaterial).color.set(p.glow);
      (f.wire.material as LineBasicMaterial).color.set(p.glow);
      (f.drops.material as LineBasicMaterial).color.set(p.house);
      const pin = this.beaconPins?.mesh.material;
      if (pin instanceof MeshBasicMaterial) pin.color.set(p.state.confirmed_fault);
      this.beaconRings?.material.color.set(p.state.confirmed_fault);
    }
    this.selectRing.material.color.set(p.glow);
  }

  /* ------------------------------------------------------------- Frame */
  update(dt: number, time: number, reduced: boolean) {
    this.time = time;
    const k = reduced ? 1 : 1 - Math.exp(-dt * 8);
    for (const kind of ['del', 'sec', 'street'] as const) {
      this.fade[kind] += (this.goal[kind] - this.fade[kind]) * k;
      if (Math.abs(this.fade[kind] - this.goal[kind]) < 0.004) this.fade[kind] = this.goal[kind];
      const group = this.groups[kind];
      if (group !== null) group.visible = this.fade[kind] > 0.01;
      if (group === null || !group.visible) continue;
      for (const f of this.fadeables[kind]) {
        if (f.material instanceof ShaderMaterial) {
          const u = f.material.uniforms.uOpacity;
          if (u !== undefined) u.value = f.base * this.fade[kind];
        } else f.material.opacity = f.base * this.fade[kind];
      }
    }
    if (this.beaconRings !== null && this.fade.street > 0.01) {
      const phase = reduced ? 0.35 : (time % 1.8) / 1.8;
      const s = 0.004 * (1.5 + phase * 4);
      this.beaconRings.base.forEach((b, i) => {
        tmpM.compose(b, tmpQ.identity(), tmpS.set(s, s, s));
        this.beaconRings?.mesh.setMatrixAt(i, tmpM);
      });
      this.beaconRings.mesh.instanceMatrix.needsUpdate = true;
      this.beaconRings.material.opacity = 0.7 * (1 - phase) * this.fade.street;
    }
  }

  /* ------------------------------------------------------------- Queries */
  /** Picks the nearest tile (L3/L4) or building (L5). */
  pick(raycaster: Raycaster, level: TierLevel): TierTarget | null {
    if (level === 5 && this.bodies !== null) {
      const hit = raycaster.intersectObject(this.bodies, false)[0];
      const id = hit?.instanceId === undefined ? undefined : this.bodyIds[hit.instanceId];
      if (id !== undefined) return { kind: 'building', id };
    }
    if (level === 3 || level === 4) {
      const wanted = level === 3 ? 'delegation' : 'sector';
      const meshes = this.tileList.filter((m) => (m.userData as { tier?: string }).tier === wanted);
      const hit = raycaster.intersectObjects(meshes, false)[0];
      const data = hit?.object.userData as { id?: string } | undefined;
      if (data?.id !== undefined) return { kind: wanted, id: data.id };
    }
    return null;
  }

  /** Centre and radius (km) of a tile for the camera and labels. */
  cellOf(kind: 'delegation' | 'sector', id: NodeId): { center: XZ; radius: number; topY: number; bounds: ReturnType<typeof ringBounds> } | null {
    const tile = (kind === 'delegation' ? this.delTiles : this.secTiles).get(id);
    return tile === undefined ? null : { center: tile.cell.center, radius: tile.cell.radius, topY: tile.topY, bounds: ringBounds(tile.cell.ring) };
  }

  /** World anchor of a label (flush on the real top face). */
  anchor(kind: 'delegation' | 'sector' | 'poste' | 'building', id: NodeId, out: Vector3): boolean {
    if (kind === 'delegation' || kind === 'sector') {
      const tile = (kind === 'delegation' ? this.delTiles : this.secTiles).get(id);
      if (tile === undefined) return false;
      out.set(tile.cell.center[0], tile.topY + 0.02, tile.cell.center[1]);
      return true;
    }
    if (kind === 'poste') {
      if (this.view?.sector.id !== id) return false;
      out.copy(this.posteTop);
      return true;
    }
    const top = this.bodyTops.get(id);
    if (top === undefined) return false;
    out.copy(top);
    return true;
  }

  /** Patch centre of the loaded street view and its extent (km), for the L5 camera. */
  patch(): { center: XZ; radius: number; topY: number } | null {
    if (this.view === null) return null;
    let r = 0.06;
    for (const lot of this.view.lots) r = Math.max(r, Math.hypot(lot.eastM, lot.northM) / 1000 + 0.02);
    return { center: this.origin, radius: r, topY: this.baseY };
  }

  loadedSector(): NodeId | null {
    return this.view?.sector.id ?? null;
  }

  groundOffset(level: TierLevel): number {
    return level === 3 ? DEL_TILE_H : level >= 4 ? DEL_TILE_H + SEC_TILE_H : 0;
  }

  hasGovernorate(gov: number): boolean {
    return this.govIndex === gov && this.delTiles.size > 0;
  }

  dispose() {
    for (const kind of ['del', 'sec', 'street'] as const) this.clearGroup(kind);
    this.selectRing.geometry.dispose();
    this.selectRing.material.dispose();
    this.host.group.remove(this.root);
    void this.time;
  }
}
