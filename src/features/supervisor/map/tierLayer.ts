/**
 * Drill-down layers of the 3D map (levels 3–4), built lazily from the tiered
 * service calls and disposed when the camera leaves them:
 *   L3  delegation sub-plateaus inside the governorate polygon (no sector seams yet)
 *   L4  sector sub-plateaus + MT/BT posts + MV feeders inside the active delegation only
 * Every tile is a bevelled micro-inset plateau coloured by its rolled-up operational status
 * (--map-tier-*: red critical, amber warning, green nominal, muted legacy / unconnected).
 * Level 5 (the street diorama) lives in streetDiorama.ts and sits on a sector tile.
 * Everything is simulated demo data on an illustrative layout (no real parcels).
 * World space follows mapGeo: 1 unit = 1 km, +x east, -z north, +y up.
 * Fades follow the camera flight: `setLevel` records where each layer starts and
 * `update(morph)` blends to the goal over the middle of the flight.
 */
import {
  BoxGeometry,
  Color,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Shape,
  ShaderMaterial,
  Vector3,
  type Raycaster,
} from 'three';
import type { DelegationDetail, GovernorateDetail, NodeId, TierStatus } from '@/types';
import { GOVERNORATES, type XZ } from './mapGeo';
import type { TierLevel, TierTarget } from './mapMeta';
import type { MapPalette } from './mapTheme';
import { partition, ringBounds, seedFromAnchor, signedArea, type Cell } from './tierGeo';

/** Delegation tile thickness above the plateau and sector tile thickness above that (km). */
export const DEL_TILE_H = 0.28;
export const SEC_TILE_H = 0.07;

export type TierFlowTone = 'normal' | 'stressed' | 'ai_anomaly' | 'confirmed_fault' | 'power_off' | 'under_investigation' | 'prosumer_exporting';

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
  /** Feeder tubes and transformer posts: overview-scale extras that must not stand inside the street diorama. */
  readonly extra: boolean;
}

interface TileInfo {
  readonly mesh: Mesh<ExtrudeGeometry, MeshStandardMaterial[]>;
  readonly cell: Cell;
  readonly status: TierStatus;
  /** World y of the tile's top face. */
  readonly topY: number;
}

type Kind = 'del' | 'sec';

const tmpM = new Matrix4();
const tmpP = new Vector3();
const tmpS = new Vector3();
const tmpQ = new Quaternion();

function shapeOf(ring: readonly XZ[]): Shape {
  const pts = signedArea(ring) < 0 ? [...ring].reverse() : ring;
  const shape = new Shape();
  pts.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
  shape.closePath();
  return shape;
}

/**
 * Bevelled sub-plateau: the footprint stays inside the cell (negative bevel offset), the top cap is
 * inset by the bevel, so neighbouring tiles meet in a crisp recessed seam.
 */
function tileGeometry(ring: readonly XZ[], height: number, radiusKm: number): ExtrudeGeometry {
  const bevelT = height * 0.3;
  const bevelS = Math.min(height * 0.9, radiusKm * 0.025);
  const geometry = new ExtrudeGeometry(shapeOf(ring), { depth: height - 2 * bevelT, bevelEnabled: true, bevelThickness: bevelT, bevelSize: bevelS, bevelOffset: -bevelS, bevelSegments: 1, curveSegments: 1 });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, bevelT, 0);
  return geometry;
}

function tileMaterials(): MeshStandardMaterial[] {
  return [new MeshStandardMaterial({ roughness: 0.8, metalness: 0.02 }), new MeshStandardMaterial({ roughness: 0.7, metalness: 0.04 })];
}

/** Feeder pulse tone of a territory (status chart; no-telemetry tones carry a plain flow). */
function flowToneOf(status: TierStatus): TierFlowTone {
  return status === 'critical' ? 'confirmed_fault' : status === 'warning' ? 'ai_anomaly' : 'normal';
}

export class TierLayer {
  private readonly host: TierHost;
  private readonly root = new Group();
  private groups: Record<Kind, Group | null> = { del: null, sec: null };
  private fadeables: Record<Kind, Fadeable[]> = { del: [], sec: [] };
  private fade: Record<Kind, number> = { del: 0, sec: 0 };
  private from: Record<Kind, number> = { del: 0, sec: 0 };
  private goal: Record<Kind, number> = { del: 0, sec: 0 };
  private extras = { from: 1, goal: 1, value: 1 };
  private delTiles = new Map<NodeId, TileInfo>();
  private secTiles = new Map<NodeId, TileInfo>();
  private hover: TierTarget | null = null;
  private tileList: Mesh[] = [];

  constructor(host: TierHost) {
    this.host = host;
    host.group.add(this.root);
  }

  /* ------------------------------------------------------------- Helpers */
  private register(kind: Kind, object: Object3D, extra = false, base = 1) {
    const mat = (object as Partial<Mesh>).material as Material | Material[] | undefined;
    const mats = mat === undefined ? [] : Array.isArray(mat) ? mat : [mat];
    for (const m of mats) {
      m.transparent = true;
      if (!(m instanceof ShaderMaterial)) m.opacity = 0;
      this.fadeables[kind].push({ material: m, base, extra });
    }
  }

  private clearGroup(kind: Kind) {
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

  private newGroup(kind: Kind): Group {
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
    this.delTiles.clear();
    this.secTiles.clear();
    const shape = GOVERNORATES[gov];
    if (detail === null || shape === undefined) {
      this.rebuildTileList();
      return;
    }
    const group = this.newGroup('del');
    const main = shape.main;
    const seeds = detail.delegations.map((d) => (d.hub === undefined ? seedFromAnchor(main, shape.label, d.anchor) : ([(d.hub.lng - 9.55) * 111.32 * Math.cos((33.9 * Math.PI) / 180), -(d.hub.lat - 33.9) * 110.574] as XZ)));
    const cells = partition(main, seeds, 0.965);
    const top = this.host.topOf(gov);
    const tubes: { points: Vector3[]; tone: TierFlowTone }[] = [];
    detail.delegations.forEach((d, i) => {
      const cell = cells[i];
      if (cell === undefined) return;
      const mesh = new Mesh(tileGeometry(cell.ring, DEL_TILE_H, cell.radius), tileMaterials());
      mesh.position.y = top;
      mesh.userData = { tier: 'delegation', id: d.id };
      group.add(mesh);
      this.register('del', mesh);
      this.delTiles.set(d.id, { mesh, cell, status: d.status, topY: top + DEL_TILE_H });
      if (station !== null && d.connectivity !== 'unconnected') {
        const a = new Vector3(station[0], top + DEL_TILE_H + 0.5, station[1]);
        const b = new Vector3(cell.center[0], top + DEL_TILE_H + 0.2, cell.center[1]);
        const mid = a.clone().lerp(b, 0.5);
        mid.y += 0.4 + a.distanceTo(b) * 0.05;
        tubes.push({ points: [a, mid, b], tone: flowToneOf(d.status) });
      }
    });
    for (const t of tubes) {
      const flow = this.host.flowTube(t.points, 0.2, t.tone);
      if (flow === null) continue;
      group.add(flow.object);
      this.register('del', flow.object, true);
    }
    this.rebuildTileList();
    this.applyPalette();
  }

  /* ------------------------------------------------------------- L4 */
  setDelegation(detail: DelegationDetail | null) {
    this.clearGroup('sec');
    this.secTiles.clear();
    const parent = detail === null ? undefined : this.delTiles.get(detail.delegation.id);
    if (detail === null || parent === undefined) {
      this.rebuildTileList();
      return;
    }
    const group = this.newGroup('sec');
    const seeds = detail.sectors.map((s) => seedFromAnchor(parent.cell.ring, parent.cell.center, s.anchor));
    const cells = partition(parent.cell.ring, seeds, 0.94);
    const base = parent.topY;
    const posts = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.4, metalness: 0.3 }), Math.max(1, detail.sectors.length));
    posts.count = detail.sectors.length;
    posts.raycast = () => undefined;
    detail.sectors.forEach((s, i) => {
      const cell = cells[i];
      if (cell === undefined) return;
      const mesh = new Mesh(tileGeometry(cell.ring, SEC_TILE_H, cell.radius), tileMaterials());
      mesh.position.y = base;
      mesh.userData = { tier: 'sector', id: s.id };
      group.add(mesh);
      this.register('sec', mesh);
      this.secTiles.set(s.id, { mesh, cell, status: s.status, topY: base + SEC_TILE_H });
      const size = Math.max(0.05, Math.min(0.18, cell.radius * 0.06));
      tmpM.compose(tmpP.set(cell.center[0], base + SEC_TILE_H, cell.center[1]), tmpQ.identity(), tmpS.set(size, size * 1.5, size));
      posts.setMatrixAt(i, tmpM);
      const a = new Vector3(parent.cell.center[0], base + SEC_TILE_H + size * 1.8, parent.cell.center[1]);
      const b = new Vector3(cell.center[0], base + SEC_TILE_H + size * 1.4, cell.center[1]);
      if (a.distanceTo(b) > 0.05 && s.connectivity !== 'unconnected') {
        const mid = a.clone().lerp(b, 0.5);
        mid.y += 0.05 + a.distanceTo(b) * 0.08;
        const tone: TierFlowTone = s.status === 'nominal' && s.transformer.loadPct >= 85 ? 'stressed' : flowToneOf(s.status);
        const flow = this.host.flowTube([a, mid, b], Math.max(0.012, cell.radius * 0.012), tone);
        if (flow !== null) {
          group.add(flow.object);
          this.register('sec', flow.object, true);
        }
      }
    });
    posts.instanceMatrix.needsUpdate = true;
    group.add(posts);
    this.register('sec', posts, true);
    this.rebuildTileList();
    this.applyPalette();
  }

  /* ------------------------------------------------------------- State */
  /** New target level: fades blend from their current value to the goal as the flight morphs. */
  setLevel(level: TierLevel) {
    this.from = { ...this.fade };
    this.goal.del = level === 3 ? 1 : level === 4 ? 0.3 : level === 5 ? 0.12 : 0;
    this.goal.sec = level === 4 ? 1 : level === 5 ? 0.32 : 0;
    this.extras.from = this.extras.value;
    this.extras.goal = level === 5 ? 0 : 1;
  }

  setHover(target: TierTarget | null) {
    this.hover = target;
    this.applyPalette();
  }

  /** Palette → tile colours (status chart, same mix as the plateaus); hover tint applied here too. */
  applyPalette() {
    const p = this.host.palette();
    const land = new Color(p.land);
    const edge = new Color(p.landEdge);
    const status = new Color();
    const paint = (tiles: Map<NodeId, TileInfo>, kind: 'delegation' | 'sector') => {
      for (const [id, tile] of tiles) {
        status.set(p.tier[tile.status]);
        const hovered = this.hover?.kind === kind && this.hover.id === id;
        const [top, side] = tile.mesh.material;
        top?.color.copy(land).lerp(status, 0.8);
        side?.color.copy(edge).lerp(status, 0.45);
        for (const m of tile.mesh.material) {
          m.emissive.set(hovered ? p.glow : p.dimEdge);
          m.emissiveIntensity = hovered ? 0.35 : 0.04;
        }
      }
    };
    paint(this.delTiles, 'delegation');
    paint(this.secTiles, 'sector');
  }

  /* ------------------------------------------------------------- Frame */
  /** `morph` (0–1) is the flight's geometry phase; at rest it is 1. */
  update(morph: number) {
    this.extras.value = this.extras.from + (this.extras.goal - this.extras.from) * morph;
    for (const kind of ['del', 'sec'] as const) {
      this.fade[kind] = this.from[kind] + (this.goal[kind] - this.from[kind]) * morph;
      const group = this.groups[kind];
      if (group !== null) group.visible = this.fade[kind] > 0.01;
      if (group === null || !group.visible) continue;
      for (const f of this.fadeables[kind]) {
        const opacity = f.base * this.fade[kind] * (f.extra ? this.extras.value : 1);
        if (f.material instanceof ShaderMaterial) {
          const u = f.material.uniforms.uOpacity;
          if (u !== undefined) u.value = opacity;
        } else {
          f.material.opacity = opacity;
          f.material.visible = opacity > 0.005;
        }
      }
    }
  }

  /* ------------------------------------------------------------- Queries */
  /** Picks the delegation (L3) or sector (L4) tile under the ray. */
  pick(raycaster: Raycaster, level: TierLevel): TierTarget | null {
    if (level !== 3 && level !== 4) return null;
    const wanted = level === 3 ? 'delegation' : 'sector';
    const meshes = this.tileList.filter((m) => (m.userData as { tier?: string }).tier === wanted);
    const hit = raycaster.intersectObjects(meshes, false)[0];
    const data = hit?.object.userData as { id?: string } | undefined;
    return data?.id === undefined ? null : { kind: wanted, id: data.id };
  }

  /** Centre, radius (km), top face and bounds of a tile for the camera, labels and the street diorama. */
  cellOf(kind: 'delegation' | 'sector', id: NodeId): { center: XZ; radius: number; topY: number; bounds: ReturnType<typeof ringBounds> } | null {
    const tile = (kind === 'delegation' ? this.delTiles : this.secTiles).get(id);
    return tile === undefined ? null : { center: tile.cell.center, radius: tile.cell.radius, topY: tile.topY, bounds: ringBounds(tile.cell.ring) };
  }

  /** World anchor of a tile label (flush on the real top face). */
  anchor(kind: 'delegation' | 'sector', id: NodeId, out: Vector3): boolean {
    const tile = (kind === 'delegation' ? this.delTiles : this.secTiles).get(id);
    if (tile === undefined) return false;
    out.set(tile.cell.center[0], tile.topY + 0.02, tile.cell.center[1]);
    return true;
  }

  groundOffset(level: TierLevel): number {
    return level === 3 ? DEL_TILE_H : level >= 4 ? DEL_TILE_H + SEC_TILE_H : 0;
  }

  dispose() {
    for (const kind of ['del', 'sec'] as const) this.clearGroup(kind);
    this.host.group.remove(this.root);
  }
}
