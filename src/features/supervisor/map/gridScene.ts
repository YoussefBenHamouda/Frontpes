/**
 * Three.js engine for the supervisor Grid Map: a sculptural 3D relief of
 * Tunisia only (no basemap, no tiles, no neighbouring countries), driven by a
 * single five-level ladder.
 * ---------------------------------------------------------------------------
 *   L1 National   7 bevelled dispatch-region slabs (governorates merged by
 *                 regionUnion.ts: no internal seam) on a dark recessed plinth, no border
 *                 ribbons, each coloured by its rolled-up status; arched 400 / 225 kV
 *                 backbone with flow pulses; Algeria / Libya interconnection markers.
 *                 Hovering a region lifts its slab and lights its links.
 *   L2 Regional   progressive split: only the active region opens into its governorate
 *                 plateaus (status colours); the other six stay unified and dimmed.
 *                 Postes Sources (HTB/HTA) and 150 / 90 kV links fade in with pulses.
 *   L3–L4         only the active governorate / delegation splits into delegation /
 *                 sector sub-plateaus (tierLayer.ts).
 *   L5 Street     the sector diorama (streetDiorama.ts).
 * Surface colours follow the status chart (--map-tier-*): red critical, amber warning,
 * green nominal, muted legacy / unconnected (src/lib/tierStatus.ts roll-up).
 * Every ladder change is a flight (cameraFlight.ts) from the live camera pose:
 * labels fade out (0–25 %), geometry and colours morph (25–75 %), new labels
 * fade in (75–100 %). Async levels wait for their data so the arrival pose is
 * exact on the first frame. Framing keeps clear of the live HUD rectangles.
 * Colours come from CSS tokens (mapTheme.ts); positions from the data service.
 * This module is reached only through a dynamic import (own `three` chunk).
 */
import {
  AdditiveBlending,
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CurvePath,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineCurve3,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NormalBlending,
  OctahedronGeometry,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  QuadraticBezierCurve3,
  Quaternion,
  Raycaster,
  RingGeometry,
  Scene,
  Shape,
  ShaderMaterial,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Curve,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AreaNode, DelegationDetail, GovernorateDetail, GridSnapshot, NationalOverview, NodeId, NodeState, SectorStreetView, TierStatus, TransmissionKv } from '@/types';
import { DISPATCH_REGION_IDS, NODE_STATES } from '@/types';
import { rollUpTierStatus, tierStatusOfNodeState, worstTierStatus } from '@/lib/tierStatus';
import { CameraFlight, phasesAt, type CameraPose, type MutablePose } from './cameraFlight';
import { ringBounds, ringCentroid } from './tierGeo';
import { unionRings } from './regionUnion';
import { TierLayer, type TierFlowTone } from './tierLayer';
import { StreetDiorama, type DioramaTone } from './streetDiorama';
import { COUNTRY_BOUNDS, GOVERNORATES, governorateAt, poleOfInaccessibility, project, type XZ } from './mapGeo';
import { TIER_ROOT, type TierLevel, type TierState, type TierTarget } from './mapMeta';
import type { MapPalette } from './mapTheme';

/* ================================================================ Constants */
const FOV = 34;
const MIN_DIST = 0.06;
const MAX_DIST = 2200;
const BASE_HEIGHT = 3;
const LOAD_HEIGHT = 10;
const PLINTH = 3.5;
/** Plateau footprint scale around its interior centre (the dark channel between neighbours is the border). */
const PLATEAU_INSET = 0.988;
const PLATEAU_INSET_GAP = 1 - PLATEAU_INSET;
const BEVEL_V = 0.05;
const BOUNDS_PAD = 60;
const ALERT_STATES: ReadonlySet<NodeState> = new Set(['ai_anomaly', 'confirmed_fault', 'power_off', 'under_investigation']);
const STRESS_RATIO = 0.85;
const DAMP_MOVE = 9;
const DAMP_TURN = 10;
const HOVER_INTERVAL_MS = 40;
const LABEL_LIFT = 6;
/** Region hover (L1) and active region (L2) plateau lifts (km, exaggerated relief). */
const HOVER_LIFT = 3.4;
const ACTIVE_LIFT = 1.6;
const TIER_POLAR: Readonly<Record<TierLevel, number>> = { 1: 0.5, 2: 0.66, 3: 0.78, 4: 0.88, 5: 0.96 };
/** Wheel zoom band per level, as multiples of the level's framing distance. */
const TIER_BAND: Readonly<Record<TierLevel, readonly [number, number]>> = { 1: [0.8, 1.25], 2: [0.55, 1.45], 3: [0.5, 1.6], 4: [0.45, 1.7], 5: [0.35, 1.9] };
const BACKBONE_RADIUS: Readonly<Record<TransmissionKv, number>> = { 400: 1.5, 225: 1.05, 150: 0.75, 90: 0.55 };
const REGIONAL_RADIUS: Readonly<Record<TransmissionKv, number>> = { 400: 0.62, 225: 0.48, 150: 0.4, 90: 0.32 };

type FlowTone = NodeState | 'stressed';
const STRESSED_INDEX = NODE_STATES.length;

export interface SceneCallbacks {
  /** A click on empty space below the national level: step out one level. */
  readonly onBackdrop: () => void;
  /** A click landed on a dispatch zone, governorate, delegation, sector or building. */
  readonly onTierPick: (target: TierTarget) => void;
  readonly onTierHover: (target: TierTarget | null, x: number, y: number) => void;
  /** Mid-flight: the old level's labels are gone, React may render the new level's labels. */
  readonly onLabelSwap: () => void;
}

/* ================================================================== Damper */
/** Frame-rate-independent exponential damping toward a goal (no overshoot). */
class Spring {
  x: number;
  goal: number;
  constructor(value: number) {
    this.x = value;
    this.goal = value;
  }
  step(dt: number, speed: number) {
    const delta = this.goal - this.x;
    this.x = Math.abs(delta) < 1e-6 ? this.goal : this.x + delta * (1 - Math.exp(-speed * dt));
  }
  set(value: number) {
    this.x = value;
    this.goal = value;
  }
  get busy(): boolean {
    return Math.abs(this.goal - this.x) > 1e-3;
  }
}

/* =================================================================== Flow shader */
const FLOW_VERTEX = /* glsl */ `
attribute float aState;
attribute float aGroup;
attribute float aGroupB;
attribute float aLen;
uniform vec3 uColors[7];
uniform float uFocus;
uniform float uHighlight;
varying float vDist;
varying vec3 vColor;
varying float vDim;
varying float vFault;
varying float vHi;
void main() {
  vDist = uv.x * aLen;
  int s = int(aState + 0.5);
  vColor = uColors[s];
  vFault = (s == 2 || s == 3) ? 1.0 : 0.0;
  bool inFocus = uFocus < -0.5 || abs(aGroup - uFocus) < 0.5 || abs(aGroupB - uFocus) < 0.5;
  vDim = inFocus ? 0.0 : 1.0;
  vHi = (uHighlight > -0.5 && (abs(aGroup - uHighlight) < 0.5 || abs(aGroupB - uHighlight) < 0.5)) ? 1.0 : 0.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FLOW_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uDash;
uniform vec3 uGlow;
uniform vec3 uDimColor;
varying float vDist;
varying vec3 vColor;
varying float vDim;
varying float vFault;
varying float vHi;
void main() {
  // Directional energy pulses; fault circuits run faster and blink; highlighted links brighten.
  float phase = fract(vDist / uDash - uTime * (1.0 + vFault * 1.6 + vHi * 0.6));
  float pulse = smoothstep(0.0, 0.18, phase) * (1.0 - smoothstep(0.32, 0.62, phase));
  float blink = 1.0 - vFault * 0.5 * (0.5 + 0.5 * sin(uTime * 16.0));
  vec3 color = mix(vColor, uGlow, pulse * 0.55 * (1.0 - vFault * 0.7) + vHi * 0.22);
  color = mix(color, uDimColor, vDim * 0.8);
  float alpha = uOpacity * min(1.0, (0.45 + 0.55 * pulse) * (1.0 + vHi * 0.7)) * (1.0 - vDim * 0.7) * blink;
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}`;

function flowMaterial(dashKm: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: FLOW_VERTEX,
    fragmentShader: FLOW_FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColors: { value: Array.from({ length: STRESSED_INDEX + 1 }, () => new Color()) },
      uFocus: { value: -1 },
      uHighlight: { value: -1 },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uDash: { value: dashKm },
      uGlow: { value: new Color() },
      uDimColor: { value: new Color() },
    },
  });
}

function stateIndex(tone: FlowTone): number {
  return tone === 'stressed' ? STRESSED_INDEX : NODE_STATES.indexOf(tone);
}

function stressOf(node: AreaNode): FlowTone {
  if (ALERT_STATES.has(node.state)) return node.state;
  const ratio = node.totalLoadKw !== null && node.capacityKw !== null && node.capacityKw > 0 ? node.totalLoadKw / node.capacityKw : 0;
  return ratio > STRESS_RATIO ? 'stressed' : 'normal';
}

/** Adds the flow attributes to a geometry (one value per vertex). */
function tagFlow(geometry: BufferGeometry, state: FlowTone, group: number, groupB: number, lengthKm: number): BufferGeometry {
  const count = geometry.getAttribute('position').count;
  const fill = (value: number) => new BufferAttribute(new Float32Array(count).fill(value), 1);
  geometry.setAttribute('aState', fill(stateIndex(state)));
  geometry.setAttribute('aGroup', fill(group));
  geometry.setAttribute('aGroupB', fill(groupB));
  geometry.setAttribute('aLen', fill(lengthKm));
  if (geometry.getAttribute('normal') !== undefined) geometry.deleteAttribute('normal');
  return geometry;
}

/* ================================================================ Scene data */
interface RegionInfo {
  readonly node: AreaNode;
  readonly gov: number;
  readonly center: XZ;
  readonly station: XZ;
  readonly stress: FlowTone;
}

/** One merged dispatch-region slab (L1 context, dimmed context at L2+). */
interface RegionSlab {
  readonly mesh: Mesh<ExtrudeGeometry, MeshStandardMaterial[]>;
  readonly zone: number;
  /** Pole of inaccessibility of the largest merged polygon: label anchor. */
  readonly label: XZ;
  readonly goal: { top: Color; side: Color };
  readonly from: { top: Color; side: Color };
  readonly lift: Spring;
}

interface TierLabelEntry {
  readonly el: HTMLElement;
  readonly kind: 'dispatch' | 'governorate' | 'delegation' | 'sector' | 'poste' | 'building';
  readonly id: NodeId;
  w: number;
  h: number;
  transform: string;
  opacity: number;
  shown: boolean;
}

interface Box2 {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** A group of materials whose opacity blends from → goal as the flight morphs. */
interface Fader {
  readonly group: Group;
  readonly materials: { readonly material: Material; readonly base: number }[];
  from: number;
  goal: number;
  value: number;
}

const tmpMatrix = new Matrix4();
const tmpLabel = new Vector3();
const tmpFit = new Vector3();
const tmpNdc = new Vector2();
const tmpPlane = new Plane();
const tmpQuat = new Quaternion();
const tmpPos = new Vector3();
const tmpScale = new Vector3();
const tmpColor = new Color();
const UP = new Vector3(0, 1, 0);

/** Shape in the extrusion plane (x, -z), optionally scaled about `about` (micro-inset). */
function ringShape(ring: readonly XZ[], about: XZ | null, scale: number): Shape {
  const shape = new Shape();
  ring.forEach(([x, z], i) => {
    const px = about === null ? x : about[0] + (x - about[0]) * scale;
    const pz = about === null ? z : about[1] + (z - about[1]) * scale;
    if (i === 0) shape.moveTo(px, -pz);
    else shape.lineTo(px, -pz);
  });
  shape.closePath();
  return shape;
}

/** Bevelled plateau: inset caps, crisp recessed seam where neighbours meet. */
function plateauGeometry(shapes: Shape[], radiusKm: number): ExtrudeGeometry {
  const bevel = Math.min(0.4, radiusKm * PLATEAU_INSET_GAP * 0.45);
  const geometry = new ExtrudeGeometry(shapes, { depth: 1 - 2 * BEVEL_V, bevelEnabled: true, bevelThickness: BEVEL_V, bevelSize: bevel, bevelOffset: 0, bevelSegments: 2, curveSegments: 1 });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, BEVEL_V, 0);
  return geometry;
}

/** Surface mix of the status colour into the land tone (sculpted, yet unmistakably the chart colour). */
const STATUS_TOP = 0.8;
const STATUS_SIDE = 0.45;

function nodeXZ(node: { readonly geo?: { readonly lng: number; readonly lat: number } }): XZ | undefined {
  return node.geo === undefined ? undefined : project(node.geo.lng, node.geo.lat);
}

function disposeObject(root: Object3D) {
  root.traverse((child) => {
    const mesh = child as Partial<Mesh>;
    mesh.geometry?.dispose();
    const material = mesh.material as Material | Material[] | undefined;
    const materials = material === undefined ? [] : Array.isArray(material) ? material : [material];
    for (const item of materials) {
      for (const value of Object.values(item)) {
        if (value !== null && typeof value === 'object' && (value as Partial<Texture>).isTexture === true) (value as Texture).dispose();
      }
      item.dispose();
    }
  });
}

function radialTexture(color: string, inner: number, alpha: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    const gradient = ctx.createRadialGradient(128, 128, 128 * inner, 128, 128, 128);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'transparent');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/* ================================================================== Engine */
export class GridScene {
  private readonly container: HTMLElement;
  private readonly callbacks: SceneCallbacks;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 1, 5000);
  /** Off-screen camera used only to fit level framing exactly. */
  private readonly probeCamera = new PerspectiveCamera(FOV, 1, 1, 5000);
  private readonly raycaster = new Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private readonly reducedMotion: boolean;
  private palette: MapPalette;

  /* Static relief. */
  private readonly relief = new Group();
  private readonly govMeshes: Mesh<ExtrudeGeometry, MeshStandardMaterial[]>[] = [];
  private readonly govGoal: { top: Color; side: Color }[] = [];
  private readonly govFrom: { top: Color; side: Color }[] = [];
  private readonly govLift: Spring[] = [];
  private govHeights: number[] = GOVERNORATES.map(() => BASE_HEIGHT);
  private plinth: Mesh<ExtrudeGeometry, MeshStandardMaterial> | null = null;
  private shadow: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  private sea: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  private readonly hemi = new HemisphereLight();
  private readonly sun = new DirectionalLight();
  private readonly ambient = new AmbientLight();

  /* Data. */
  private snapshot: GridSnapshot | null = null;
  private overview: NationalOverview | null = null;
  private regions = new Map<NodeId, RegionInfo>();
  private regionByGov = new Map<number, RegionInfo>();
  private dispatchGovs = new Map<string, number[]>();
  private govDispatch: number[] = GOVERNORATES.map(() => -1);
  private dispatchAnchors = new Map<string, { x: number; z: number; zone: number }>();
  private regionSlabs: RegionSlab[] = [];
  /** Effective status per governorate (tier roll-up, worsened by a live snapshot alert). */
  private govStatus: TierStatus[] = GOVERNORATES.map(() => 'nominal');
  private zoneStatus: TierStatus[] = DISPATCH_REGION_IDS.map(() => 'nominal');
  /** Dispatch index whose governorates are currently drawn split (-1: none); swaps mid-morph. */
  private shownSplit = -1;

  /* Level layers. */
  private national: Fader | null = null;
  private regional: Fader | null = null;
  private regionalId: string | null = null;
  private backbone: ShaderMaterial | null = null;
  private borderMarkers: InstancedMesh | null = null;
  private readonly flows = new Set<ShaderMaterial>();
  private readonly tierGroup = new Group();
  private readonly tierLayer: TierLayer;
  private diorama: StreetDiorama | null = null;
  private dioramaFrom = 0;
  private dioramaGoal = 0;
  private incident: { buildingId: NodeId; state: NodeState } | null = null;
  private selectedBuilding: NodeId | null = null;
  private loaded = { gov: '', del: '', sec: '' };
  private clearPending = { gov: false, del: false, sec: false };

  /* Ladder + flight. */
  private tier: TierState = TIER_ROOT;
  private tierBand: readonly [number, number] = [-Infinity, Infinity];
  private panBox: Box2 = { minX: COUNTRY_BOUNDS.minX - BOUNDS_PAD, maxX: COUNTRY_BOUNDS.maxX + BOUNDS_PAD, minZ: COUNTRY_BOUNDS.minZ - BOUNDS_PAD, maxZ: COUNTRY_BOUNDS.maxZ + BOUNDS_PAD };
  private readonly flight = new CameraFlight();
  private readonly pose: MutablePose = { x: 0, z: 0, logD: 0, az: 0, polar: 0 };
  /** Crossfade clock (keeps running when the user grabs the camera mid-flight). */
  private phase = { start: 0, duration: 0, pending: false, pendingSince: 0, swapped: true, labelStart: 1 };
  private labelOpacity = 1;
  private tierHover: TierTarget | null = null;
  private hoverZone = -1;
  private hoverGov = -1;

  /* Interaction state. */
  private readonly tx: Spring;
  private readonly tz: Spring;
  private readonly ty = new Spring(BASE_HEIGHT);
  private readonly logD: Spring;
  private readonly az = new Spring(0);
  private readonly polar = new Spring(TIER_POLAR[1]);
  private stateFilter: ReadonlySet<NodeState> | null = null;
  private hoverEnabled = true;
  private flat = false;
  private pointers = new Map<number, { x: number; y: number; startX: number; startY: number; button: number; mod: boolean }>();
  private pinch: { dist: number; angle: number; midX: number; midY: number } | null = null;
  private pendingHover: { x: number; y: number } | null = null;
  private lastHoverPick = 0;
  private groundCache = { x: Number.NaN, z: Number.NaN, gov: -1 };
  private readonly shownBoxes: { l: number; t: number; r: number; b: number }[] = [];
  private readonly projectedLabels: { label: TierLabelEntry; sx: number; sy: number }[] = [];
  private hudRects: { l: number; t: number; r: number; b: number }[] = [];
  private free = { l: 0, t: 0, r: 1, b: 1 };
  private freeCorners: { l: number; t: number; r: number; b: number }[] = [];
  private hudObserver: ResizeObserver | null = null;
  private leaderSvg: SVGSVGElement | null = null;
  private leaders: { line: SVGLineElement; dot: SVGCircleElement }[] = [];
  private leaderUsed = 0;
  private tierLabels: TierLabelEntry[] = [];
  private labelLayer: HTMLElement | null = null;
  private frame = 0;
  private lastTime = 0;
  private time = 0;
  private width = 1;
  private height = 1;
  private flatRelief = false;
  private disposed = false;

  constructor(container: HTMLElement, palette: MapPalette, callbacks: SceneCallbacks, reducedMotion: boolean) {
    this.container = container;
    this.callbacks = callbacks;
    this.palette = palette;
    this.reducedMotion = reducedMotion;
    // Throws when WebGL is unavailable: the caller shows the fallback.
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setClearAlpha(0);
    const canvas = this.renderer.domElement;
    canvas.className = 'map-webgl';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    this.scene.fog = new Fog(new Color(), 1e5, 2e5);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.ambient, this.relief, this.tierGroup);
    this.tierLayer = new TierLayer({
      group: this.tierGroup,
      palette: () => this.palette,
      topOf: (gov) => this.topOf(gov),
      flowTube: (points, radius, tone) => this.tierFlowTube(points, radius, tone),
    });
    this.buildRelief();
    this.tx = new Spring(COUNTRY_BOUNDS.centerX);
    this.tz = new Spring(COUNTRY_BOUNDS.centerZ);
    this.logD = new Spring(Math.log(600));

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    const home = this.tierPose(TIER_ROOT);
    if (home !== null) this.applyPose(home);
    this.applyPalette(palette);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);
    container.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.start();
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__gridScene = this;
  }

  /* ------------------------------------------------------------- Lifecycle */
  private start() {
    if (this.frame !== 0 || this.disposed) return;
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly onVisibility = () => {
    if (document.hidden) this.stop();
    else this.start();
  };

  dispose() {
    this.disposed = true;
    this.stop();
    this.resizeObserver.disconnect();
    this.hudObserver?.disconnect();
    this.leaderSvg?.remove();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerUp);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    canvas.removeEventListener('wheel', this.onWheel);
    canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.container.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.diorama?.dispose();
    this.diorama = null;
    this.tierLayer.dispose();
    disposeObject(this.scene);
    this.scene.clear();
    this.flows.clear();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    canvas.remove();
  }

  private resize() {
    this.measureLabels();
    const rect = this.container.getBoundingClientRect();
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.computeFree();
  }

  /* ------------------------------------------------------------- Relief */
  private buildRelief() {
    const plinthShapes: Shape[] = [];
    GOVERNORATES.forEach((gov, index) => {
      plinthShapes.push(...gov.rings.map((ring) => ringShape(ring, null, 1)));
      // Micro-inset + bevelled top: the dark channel between split neighbours marks the border.
      const shapes = gov.rings.map((ring) => ringShape(ring, ring === gov.main ? gov.label : ringCentroid(ring), PLATEAU_INSET));
      const geometry = plateauGeometry(shapes, gov.radiusKm);
      const mesh = new Mesh(geometry, [new MeshStandardMaterial({ roughness: 0.86, metalness: 0.02 }), new MeshStandardMaterial({ roughness: 0.7, metalness: 0.04 })]);
      mesh.scale.y = BASE_HEIGHT;
      mesh.userData = { gov: index };
      this.govMeshes.push(mesh);
      this.govGoal.push({ top: new Color(), side: new Color() });
      this.govFrom.push({ top: new Color(), side: new Color() });
      this.govLift.push(new Spring(0));
      this.relief.add(mesh);
    });
    const plinthGeometry = new ExtrudeGeometry(plinthShapes, { depth: 1, bevelEnabled: false });
    plinthGeometry.rotateX(-Math.PI / 2);
    this.plinth = new Mesh(plinthGeometry, new MeshStandardMaterial({ roughness: 1, metalness: 0 }));
    this.plinth.scale.y = PLINTH;
    this.plinth.position.y = -PLINTH;
    this.plinth.raycast = () => undefined;
    this.relief.add(this.plinth);

    const size = COUNTRY_BOUNDS.radius * 2.6;
    this.shadow = new Mesh(new PlaneGeometry(size, size).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.shadow.position.set(COUNTRY_BOUNDS.centerX + 18, -PLINTH - 0.4, COUNTRY_BOUNDS.centerZ + 24);
    this.shadow.raycast = () => undefined;
    this.relief.add(this.shadow);
    // Quiet Mediterranean framing: a soft tonal pool under the plinth (no neighbouring land is drawn).
    const seaSize = COUNTRY_BOUNDS.radius * 4.2;
    this.sea = new Mesh(new PlaneGeometry(seaSize, seaSize).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.sea.position.set(COUNTRY_BOUNDS.centerX + 60, -PLINTH - 0.8, COUNTRY_BOUNDS.centerZ - 40);
    this.sea.raycast = () => undefined;
    this.sea.renderOrder = -1;
    this.relief.add(this.sea);
  }

  /* ------------------------------------------------------------- Palette */
  applyPalette(palette: MapPalette) {
    this.palette = palette;
    (this.scene.fog as Fog).color.set(palette.fog);
    this.hemi.color.set(palette.house);
    this.hemi.groundColor.set(palette.dimEdge);
    this.hemi.intensity = palette.dark ? 1.1 : 1.35;
    this.sun.intensity = palette.dark ? 1.7 : 2.1;
    this.ambient.intensity = palette.dark ? 0.35 : 0.25;
    this.plinth?.material.color.set(palette.plinth);
    for (const [mesh, texture] of [
      [this.shadow, () => radialTexture(palette.shadow, 0.04, 1)],
      [this.sea, () => radialTexture(palette.dark ? palette.landEdge : palette.connLegacy, 0.25, palette.dark ? 0.22 : 0.28)],
    ] as const) {
      if (mesh === null) continue;
      mesh.material.map?.dispose();
      mesh.material.map = texture();
      mesh.material.needsUpdate = true;
    }
    for (const material of this.flows) this.paintFlow(material);
    this.paintNational();
    this.paintRegional();
    this.tierLayer.applyPalette();
    this.diorama?.applyPalette();
    this.updateGovGoals(true);
  }

  private paintFlow(material: ShaderMaterial) {
    const palette = this.palette;
    const colors = material.uniforms.uColors?.value as Color[] | undefined;
    colors?.forEach((color, i) => {
      const state = NODE_STATES[i];
      color.set(state === undefined ? palette.highLoad : state === 'normal' ? palette.glow : palette.state[state]);
    });
    (material.uniforms.uGlow?.value as Color | undefined)?.set(palette.house);
    (material.uniforms.uDimColor?.value as Color | undefined)?.set(palette.dimEdge);
    material.blending = palette.dark ? AdditiveBlending : NormalBlending;
  }

  /* ------------------------------------------------------------- Data */
  /** Flattens the load relief (every plateau at base height); heights are rebuilt from the same snapshot. */
  setFlatRelief(flat: boolean) {
    if (this.flatRelief === flat) return;
    this.flatRelief = flat;
    if (this.snapshot !== null) this.setData(this.snapshot);
  }

  setData(snapshot: GridSnapshot) {
    this.snapshot = snapshot;
    this.regions.clear();
    this.regionByGov.clear();
    const regionNodes = Object.values(snapshot.nodes).filter((node): node is AreaNode => node.level === 'region');
    for (const node of regionNodes) {
      const gov = GOVERNORATES.findIndex((shape) => shape.iso === node.isoCode);
      const shape = GOVERNORATES[gov];
      if (shape === undefined) continue;
      const station = node.feeder === undefined ? nodeXZ(node) : project(node.feeder.substationGeo.lng, node.feeder.substationGeo.lat);
      const info: RegionInfo = { node, gov, center: shape.label, station: station ?? shape.label, stress: stressOf(node) };
      this.regions.set(node.id, info);
      this.regionByGov.set(gov, info);
    }
    this.rebuildDispatch();
    // One height per dispatch region (its total load): split governorates sit exactly flush with the
    // slab they came from, so the progressive split never pops. Governorates outside any region
    // (overview not loaded yet) scale on their own load.
    const loadOf = (gov: number) => this.regionByGov.get(gov)?.node.totalLoadKw ?? 0;
    const zoneLoad = DISPATCH_REGION_IDS.map((id) => (this.dispatchGovs.get(id) ?? []).reduce((sum, g) => sum + loadOf(g), 0));
    const maxZone = Math.max(1, ...zoneLoad);
    const maxGov = Math.max(1, ...GOVERNORATES.map((_, g) => loadOf(g)));
    this.govHeights = GOVERNORATES.map((_, g) => {
      const zone = this.govDispatch[g] ?? -1;
      return BASE_HEIGHT + (this.flatRelief ? 0 : LOAD_HEIGHT) * Math.sqrt(zone === -1 ? loadOf(g) / maxGov : (zoneLoad[zone] ?? 0) / maxZone);
    });
    this.govMeshes.forEach((mesh, i) => (mesh.scale.y = this.govHeights[i] ?? BASE_HEIGHT));
    this.computeStatuses();
    this.buildRegionSlabs();
    this.buildNational();
    this.regionalId = null;
    this.syncRegional();
    this.groundCache.x = Number.NaN;
    this.updateGovGoals(true);
    this.renderer.compile(this.scene, this.camera);
    if (this.phase.pending) this.flyToTier();
  }

  /** National overview: dispatch zones, HTB backbone classes and cross-border ties. */
  setOverview(overview: NationalOverview) {
    this.overview = overview;
    if (this.snapshot !== null) this.setData(this.snapshot);
  }

  private rebuildDispatch() {
    this.dispatchGovs.clear();
    this.dispatchAnchors.clear();
    this.govDispatch = GOVERNORATES.map(() => -1);
    if (this.overview === null) return;
    for (const zone of this.overview.dispatchRegions) {
      const index = DISPATCH_REGION_IDS.indexOf(zone.id);
      const govs = zone.governorateIds.map((id) => this.regions.get(id)?.gov).filter((g): g is number => g !== undefined);
      this.dispatchGovs.set(zone.id, govs);
      for (const g of govs) this.govDispatch[g] = index;
    }
  }

  /**
   * Effective statuses: each governorate takes the worse of its tier roll-up (overview) and its live
   * snapshot alert (incidents, scenarios); each region rolls up its governorates with the same rule
   * the data uses (src/lib/tierStatus.ts), so colours and statuses agree.
   */
  private computeStatuses() {
    const tierOf = new Map<NodeId, TierStatus>();
    for (const zone of this.overview?.dispatchRegions ?? []) for (const [id, status] of Object.entries(zone.governorateStatus)) tierOf.set(id, status);
    this.govStatus = GOVERNORATES.map((_, g) => {
      const region = this.regionByGov.get(g);
      if (region === undefined) return 'nominal';
      return worstTierStatus(tierOf.get(region.node.id) ?? 'nominal', tierStatusOfNodeState(region.node.state));
    });
    this.zoneStatus = DISPATCH_REGION_IDS.map((id) => rollUpTierStatus((this.dispatchGovs.get(id) ?? []).map((g) => this.govStatus[g] ?? 'nominal')));
  }

  /** L1: one seamless bevelled slab per dispatch region (governorate polygons merged, no internal seam). */
  private buildRegionSlabs() {
    for (const slab of this.regionSlabs) {
      this.relief.remove(slab.mesh);
      slab.mesh.geometry.dispose();
      for (const material of slab.mesh.material) material.dispose();
    }
    this.regionSlabs = [];
    this.dispatchAnchors.clear();
    DISPATCH_REGION_IDS.forEach((id, zone) => {
      const govs = this.dispatchGovs.get(id) ?? [];
      if (govs.length === 0) return;
      const rings = unionRings(govs.map((g) => GOVERNORATES[g]?.rings ?? []));
      const main = rings[0];
      if (main === undefined) return;
      const label = poleOfInaccessibility(main);
      let radius = 1;
      for (const [x, z] of main) radius = Math.max(radius, Math.hypot(x - label[0], z - label[1]));
      const shapes = rings.map((ring) => ringShape(ring, ring === main ? label : ringCentroid(ring), PLATEAU_INSET));
      const mesh = new Mesh(plateauGeometry(shapes, radius), [new MeshStandardMaterial({ roughness: 0.86, metalness: 0.02 }), new MeshStandardMaterial({ roughness: 0.7, metalness: 0.04 })]);
      const first = govs[0] ?? 0;
      mesh.scale.y = this.govHeights[first] ?? BASE_HEIGHT;
      mesh.userData = { zone };
      this.relief.add(mesh);
      this.regionSlabs.push({ mesh, zone, label, goal: { top: new Color(), side: new Color() }, from: { top: new Color(), side: new Color() }, lift: new Spring(0) });
      this.dispatchAnchors.set(id, { x: label[0], z: label[1], zone });
    });
    this.shownSplit = this.splitTarget();
    this.applySplit();
  }

  /** Dispatch index whose governorates the current level shows split (L2 active region, L3+ the focus's region). */
  private splitTarget(): number {
    if (this.tier.level === 1) return -1;
    if (this.tier.level === 2) return this.tier.dispatchId === null ? -1 : DISPATCH_REGION_IDS.indexOf(this.tier.dispatchId);
    return this.govDispatch[this.govIndexOfRegion(this.tier.governorateId)] ?? -1;
  }

  /** Swaps slab ↔ governorate plateaus (same height and footprint, so the swap is seamless). */
  private applySplit() {
    const hasSlab = new Set(this.regionSlabs.map((slab) => slab.zone));
    this.govMeshes.forEach((mesh, g) => {
      const zone = this.govDispatch[g] ?? -1;
      mesh.visible = zone === -1 || !hasSlab.has(zone) || zone === this.shownSplit;
    });
    for (const slab of this.regionSlabs) slab.mesh.visible = slab.zone !== this.shownSplit;
  }

  private slabOf(zone: number): RegionSlab | undefined {
    return this.regionSlabs.find((slab) => slab.zone === zone);
  }

  private topOf(gov: number): number {
    return this.govHeights[gov] ?? BASE_HEIGHT;
  }

  /** Plateau top including the live hover / active lift (of the slab when the region is merged). */
  private liftedTop(gov: number): number {
    const mesh = this.govMeshes[gov];
    const lift = mesh === undefined || mesh.visible ? (mesh?.position.y ?? 0) : (this.slabOf(this.govDispatch[gov] ?? -1)?.mesh.position.y ?? 0);
    return this.topOf(gov) + lift;
  }

  private zoneIdOf(gov: number): string | null {
    return DISPATCH_REGION_IDS[this.govDispatch[gov] ?? -1] ?? null;
  }

  private makeFader(group: Group): Fader {
    const materials: Fader['materials'][number][] = [];
    group.traverse((child) => {
      const material = (child as Partial<Mesh>).material as Material | Material[] | undefined;
      for (const m of material === undefined ? [] : Array.isArray(material) ? material : [material]) {
        m.transparent = true;
        materials.push({ material: m, base: (m.userData as { base?: number }).base ?? 1 });
      }
    });
    return { group, materials, from: 0, goal: 0, value: 0 };
  }

  private applyFader(fader: Fader | null, morph: number) {
    if (fader === null) return;
    fader.value = fader.from + (fader.goal - fader.from) * morph;
    fader.group.visible = fader.value > 0.01;
    if (!fader.group.visible) return;
    for (const { material, base } of fader.materials) {
      if (material instanceof ShaderMaterial) {
        const u = material.uniforms.uOpacity;
        if (u !== undefined) u.value = base * fader.value;
      } else material.opacity = base * fader.value;
    }
  }

  private addFlow(material: ShaderMaterial) {
    this.paintFlow(material);
    this.flows.add(material);
    // Layers dispose their own materials: stop animating them when they go.
    material.addEventListener('dispose', () => this.flows.delete(material));
  }

  /** Arched tube between two points (shared by the national and regional layers). */
  private arc(a: Vector3, b: Vector3, lift: number, radius: number, tone: FlowTone, group: number, groupB: number): BufferGeometry {
    const mid = a.clone().lerp(b, 0.5);
    mid.y += lift;
    const curve = new QuadraticBezierCurve3(a, mid, b);
    return tagFlow(new TubeGeometry(curve, 40, radius, 6, false), tone, group, groupB, curve.getLength());
  }

  private linkTone(a: RegionInfo, b: RegionInfo | undefined): FlowTone {
    const bState = b?.node.state ?? 'normal';
    if (ALERT_STATES.has(a.node.state)) return a.node.state;
    if (ALERT_STATES.has(bState)) return bState;
    return a.stress === 'stressed' || b?.stress === 'stressed' ? 'stressed' : 'normal';
  }

  /**
   * L1: arched 400 / 225 kV backbone between primary substations (group = dispatch index of each
   * end, so hovering a region lights its links), substation nodes and Algeria / Libya interconnection
   * markers at the end of short stubs.
   */
  private buildNational() {
    if (this.national !== null) {
      this.scene.remove(this.national.group);
      for (const { material } of this.national.materials) if (material instanceof ShaderMaterial) this.flows.delete(material);
      disposeObject(this.national.group);
    }
    this.backbone = null;
    this.borderMarkers = null;
    const group = new Group();
    const tubes: BufferGeometry[] = [];
    const stations = new Set<RegionInfo>();
    const markers: Vector3[] = [];
    for (const link of this.overview?.transmission ?? []) {
      if (link.voltageKv !== 400 && link.voltageKv !== 225) continue;
      const a = this.regions.get(link.fromGovernorateId);
      const b = this.regions.get(link.toGovernorateId);
      if (a === undefined || b === undefined) continue;
      stations.add(a);
      stations.add(b);
      const pa = new Vector3(a.station[0], this.topOf(a.gov) + 0.8, a.station[1]);
      const pb = new Vector3(b.station[0], this.topOf(b.gov) + 0.8, b.station[1]);
      tubes.push(this.arc(pa, pb, 3 + pa.distanceTo(pb) * 0.11, BACKBONE_RADIUS[link.voltageKv], this.linkTone(a, b), this.govDispatch[a.gov] ?? -1, this.govDispatch[b.gov] ?? -1));
    }
    for (const tie of this.overview?.crossBorder ?? []) {
      const a = this.regions.get(tie.governorateId);
      if (a === undefined) continue;
      stations.add(a);
      const rad = (tie.bearingDeg * Math.PI) / 180;
      const pa = new Vector3(a.station[0], this.topOf(a.gov) + 0.8, a.station[1]);
      const end = new Vector3(a.station[0] + Math.sin(rad) * 46, BASE_HEIGHT + 0.4, a.station[1] - Math.cos(rad) * 46);
      tubes.push(this.arc(pa, end, 4, BACKBONE_RADIUS[tie.voltageKv] * 0.8, 'normal', this.govDispatch[a.gov] ?? -1, -9));
      markers.push(end);
    }
    if (tubes.length > 0) {
      const merged = mergeGeometries(tubes, false);
      for (const geometry of tubes) geometry.dispose();
      if (merged !== null) {
        const material = flowMaterial(30);
        this.addFlow(material);
        const mesh = new Mesh(merged, material);
        mesh.raycast = () => undefined;
        mesh.renderOrder = 2;
        group.add(mesh);
        this.backbone = material;
      }
    }
    const list = [...stations];
    if (list.length > 0) {
      const nodes = new InstancedMesh(new CylinderGeometry(1, 1.25, 1, 10).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.4, metalness: 0.2, emissiveIntensity: 0.45 }), list.length);
      list.forEach((r, i) => {
        tmpMatrix.compose(tmpPos.set(r.station[0], this.topOf(r.gov), r.station[1]), tmpQuat.identity(), tmpScale.set(1.7, 1.5, 1.7));
        nodes.setMatrixAt(i, tmpMatrix);
      });
      nodes.raycast = () => undefined;
      nodes.userData = { role: 'stations' };
      group.add(nodes);
    }
    if (markers.length > 0) {
      const ring = new InstancedMesh(new RingGeometry(0.72, 1, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ depthWrite: false }), markers.length);
      const pin = new InstancedMesh(new OctahedronGeometry(1, 0), new MeshBasicMaterial(), markers.length);
      markers.forEach((p, i) => {
        tmpMatrix.compose(tmpPos.copy(p), tmpQuat.identity(), tmpScale.set(6, 1, 6));
        ring.setMatrixAt(i, tmpMatrix);
        tmpMatrix.compose(tmpPos.copy(p).setY(p.y + 2.4), tmpQuat.identity(), tmpScale.set(1.8, 2.6, 1.8));
        pin.setMatrixAt(i, tmpMatrix);
      });
      (ring.material as MeshBasicMaterial).userData = { base: 0.7 };
      for (const mesh of [ring, pin]) {
        mesh.raycast = () => undefined;
        mesh.renderOrder = 2;
        group.add(mesh);
      }
      this.borderMarkers = pin;
    }
    this.scene.add(group);
    const previous = this.national;
    this.national = this.makeFader(group);
    this.national.goal = this.nationalGoal(this.tier.level);
    this.national.from = this.national.goal;
    this.national.value = previous?.value ?? this.national.goal;
    this.paintNational();
    this.applyFader(this.national, 1);
  }

  private paintNational() {
    const group = this.national?.group;
    if (group === undefined) return;
    group.traverse((child) => {
      if (!(child instanceof InstancedMesh)) return;
      const material = child.material as MeshStandardMaterial | MeshBasicMaterial;
      material.color.set(this.palette.glow);
      if (material instanceof MeshStandardMaterial) material.emissive.set(this.palette.glow);
    });
  }

  private nationalGoal(level: TierLevel): number {
    return level === 1 ? 1 : level === 2 ? 0.3 : 0;
  }

  /**
   * L2: the active region's Postes Sources (HTB/HTA yard: pad, two transformers, gantry, status halo)
   * and every transmission link touching it (150 / 90 kV feeders and the through backbone), arched
   * and pulsing. Built when the region changes, faded with the flight, disposed when replaced.
   */
  private syncRegional() {
    const id = this.tier.level === 2 ? this.tier.dispatchId : null;
    if (id === this.regionalId && this.regional !== null) return;
    if (id === null) {
      if (this.regional !== null) this.regional.goal = 0;
      return;
    }
    if (this.regional !== null) {
      this.scene.remove(this.regional.group);
      for (const { material } of this.regional.materials) if (material instanceof ShaderMaterial) this.flows.delete(material);
      disposeObject(this.regional.group);
      this.regional = null;
    }
    this.regionalId = id;
    const govs = this.dispatchGovs.get(id) ?? [];
    if (govs.length === 0) return;
    const inRegion = new Set(govs);
    const box = this.boxOfGovs(govs);
    const span = box === null ? 120 : Math.hypot(box.maxX - box.minX, box.maxZ - box.minZ);
    const f = MathUtils.clamp(span / 260, 0.28, 1.1);
    const group = new Group();
    const lift = (gov: number) => (inRegion.has(gov) ? ACTIVE_LIFT : 0);
    const members = govs.map((g) => this.regionByGov.get(g)).filter((r): r is RegionInfo => r !== undefined);
    const pads = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.8, metalness: 0.05 }), Math.max(1, members.length));
    const tanks = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.35, metalness: 0.45, emissiveIntensity: 0.3 }), Math.max(1, members.length * 2));
    const gantry = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.5, metalness: 0.5 }), Math.max(1, members.length * 3));
    const halos = new InstancedMesh(new RingGeometry(0.84, 1, 56).rotateX(-Math.PI / 2), new MeshBasicMaterial({ depthWrite: false }), Math.max(1, members.length));
    (halos.material as MeshBasicMaterial).userData = { base: 0.85 };
    for (const mesh of [pads, tanks, gantry, halos]) mesh.count = 0;
    members.forEach((r, i) => {
      const [x, z] = r.station;
      const top = this.topOf(r.gov) + lift(r.gov);
      tmpMatrix.compose(tmpPos.set(x, top, z), tmpQuat.identity(), tmpScale.set(4.4 * f, 0.3 * f, 3.2 * f));
      pads.setMatrixAt(i, tmpMatrix);
      for (const side of [0, 1]) {
        tmpMatrix.compose(tmpPos.set(x + (side === 0 ? -1 : 1) * f, top + 0.3 * f, z + 0.3 * f), tmpQuat.identity(), tmpScale.set(1.2 * f, 1.5 * f, 1.3 * f));
        tanks.setMatrixAt(i * 2 + side, tmpMatrix);
      }
      for (const side of [-1, 1]) {
        tmpMatrix.compose(tmpPos.set(x + side * 1.9 * f, top + 0.3 * f, z - 1.1 * f), tmpQuat.identity(), tmpScale.set(0.16 * f, 2.6 * f, 0.16 * f));
        gantry.setMatrixAt(i * 3 + (side === -1 ? 0 : 1), tmpMatrix);
      }
      tmpMatrix.compose(tmpPos.set(x, top + 2.75 * f, z - 1.1 * f), tmpQuat.identity(), tmpScale.set(4 * f, 0.16 * f, 0.16 * f));
      gantry.setMatrixAt(i * 3 + 2, tmpMatrix);
      tmpMatrix.compose(tmpPos.set(x, top + 0.05, z), tmpQuat.identity(), tmpScale.set(5.4 * f, 1, 5.4 * f));
      halos.setMatrixAt(i, tmpMatrix);
      halos.setColorAt(i, tmpColor.set(r.stress === 'stressed' ? this.palette.highLoad : r.stress === 'normal' ? this.palette.glow : this.palette.state[r.stress]));
    });
    pads.count = members.length;
    tanks.count = members.length * 2;
    gantry.count = members.length * 3;
    halos.count = members.length;
    for (const mesh of [pads, tanks, gantry, halos]) {
      mesh.raycast = () => undefined;
      group.add(mesh);
    }
    halos.renderOrder = 1;
    const tubes: BufferGeometry[] = [];
    for (const link of this.overview?.transmission ?? []) {
      const a = this.regions.get(link.fromGovernorateId);
      const b = this.regions.get(link.toGovernorateId);
      if (a === undefined || b === undefined || (!inRegion.has(a.gov) && !inRegion.has(b.gov))) continue;
      const pa = new Vector3(a.station[0], this.topOf(a.gov) + lift(a.gov) + 2.2 * f, a.station[1]);
      const pb = new Vector3(b.station[0], this.topOf(b.gov) + lift(b.gov) + 2.2 * f, b.station[1]);
      const regional = link.voltageKv === 150 || link.voltageKv === 90;
      tubes.push(this.arc(pa, pb, (1.2 + pa.distanceTo(pb) * 0.12) * (regional ? 1 : 0.8), REGIONAL_RADIUS[link.voltageKv] * f * (regional ? 1.15 : 0.85), this.linkTone(a, b), inRegion.has(a.gov) ? 0 : -5, inRegion.has(b.gov) ? 0 : -5));
    }
    if (tubes.length > 0) {
      const merged = mergeGeometries(tubes, false);
      for (const geometry of tubes) geometry.dispose();
      if (merged !== null) {
        const material = flowMaterial(Math.max(4, span * 0.06));
        const focus = material.uniforms.uFocus;
        if (focus !== undefined) focus.value = 0;
        this.addFlow(material);
        const mesh = new Mesh(merged, material);
        mesh.raycast = () => undefined;
        mesh.renderOrder = 2;
        group.add(mesh);
      }
    }
    this.scene.add(group);
    this.regional = this.makeFader(group);
    this.regional.goal = this.tier.level === 2 ? 1 : 0;
    this.regional.from = 0;
    this.paintRegional();
    this.applyFader(this.regional, 0);
  }

  private paintRegional() {
    const group = this.regional?.group;
    if (group === undefined) return;
    const meshes = group.children.filter((c): c is InstancedMesh => c instanceof InstancedMesh);
    const [pads, tanks, gantry] = meshes;
    (pads?.material as MeshStandardMaterial | undefined)?.color.set(this.palette.street);
    const tank = tanks?.material as MeshStandardMaterial | undefined;
    tank?.color.set(this.palette.house);
    tank?.emissive.set(this.palette.glow);
    (gantry?.material as MeshStandardMaterial | undefined)?.color.set(this.palette.dimEdge);
  }

  /* ------------------------------------------------------------- Colours */
  private passesFilter(region: RegionInfo | undefined): boolean {
    if (region === undefined || this.stateFilter === null) return true;
    return NODE_STATES.some((s) => this.stateFilter?.has(s) === true && region.node.stateCounts[s] > 0);
  }

  private zonePassesFilter(zone: number): boolean {
    if (this.stateFilter === null) return true;
    return (this.dispatchGovs.get(DISPATCH_REGION_IDS[zone] ?? '') ?? []).some((g) => this.passesFilter(this.regionByGov.get(g)));
  }

  /**
   * Goal colours for the current level (blended in by the flight morph, damped at rest). Every
   * selectable plateau shows its status colour (--map-tier-*); context recedes into the dim tone
   * while keeping a trace of its status.
   *   L1  region slabs: status of the region.
   *   L2  the active region's governorates: own status; other slabs dimmed.
   *   L3+ the focus governorate is the dark base under its delegation tiles; its siblings and
   *       the other slabs are dimmed context.
   */
  private updateGovGoals(snap = false) {
    const p = this.palette;
    const land = new Color(p.land);
    const edge = new Color(p.landEdge);
    const dim = new Color(p.dim);
    const dimEdge = new Color(p.dimEdge);
    const glow = new Color(p.glow);
    const status = new Color();
    const level = this.tier.level;
    const activeZone = this.splitTarget();
    const focusGov = level >= 3 ? this.govIndexOfRegion(this.tier.governorateId) : -1;
    const paint = (goal: { top: Color; side: Color }, tone: TierStatus, role: 'live' | 'context' | 'base', hovered: boolean, passes: boolean) => {
      status.set(p.tier[tone]);
      if (role === 'live') {
        goal.top.copy(land).lerp(status, STATUS_TOP);
        goal.side.copy(edge).lerp(status, STATUS_SIDE);
        if (hovered) {
          goal.top.lerp(glow, 0.14);
          goal.side.lerp(glow, 0.22);
        }
      } else if (role === 'base') {
        goal.top.copy(edge).lerp(status, 0.18);
        goal.side.copy(edge).lerp(status, 0.12);
      } else {
        goal.top.copy(dim).lerp(status, level === 2 ? 0.24 : 0.14);
        goal.side.copy(dimEdge);
      }
      if (!passes && level <= 2) {
        goal.top.lerp(dim, 0.75);
        goal.side.lerp(dimEdge, 0.75);
      }
    };
    for (const slab of this.regionSlabs) {
      const tone = this.zoneStatus[slab.zone] ?? 'nominal';
      paint(slab.goal, tone, level === 1 ? 'live' : 'context', level === 1 && slab.zone === this.hoverZone, this.zonePassesFilter(slab.zone));
      if (snap) {
        slab.mesh.material[0]?.color.copy(slab.goal.top);
        slab.mesh.material[1]?.color.copy(slab.goal.side);
      }
    }
    this.govMeshes.forEach((_, i) => {
      const goal = this.govGoal[i];
      if (goal === undefined) return;
      const zone = this.govDispatch[i] ?? -1;
      const tone = this.govStatus[i] ?? 'nominal';
      let role: 'live' | 'context' | 'base' = 'context';
      if (level === 1) role = 'live';
      else if (level === 2) role = zone === activeZone || zone === -1 ? 'live' : 'context';
      else if (i === focusGov) role = 'base';
      paint(goal, tone, role, i === this.hoverGov, this.passesFilter(this.regionByGov.get(i)));
      if (snap) {
        this.govMeshes[i]?.material[0]?.color.copy(goal.top);
        this.govMeshes[i]?.material[1]?.color.copy(goal.side);
      }
    });
  }

  /* ------------------------------------------------------------- Public API */
  setStateFilter(filter: ReadonlySet<NodeState> | null) {
    this.stateFilter = filter;
    this.updateGovGoals();
  }

  setHoverEnabled(enabled: boolean) {
    this.hoverEnabled = enabled;
    if (!enabled) this.clearHover();
  }

  setLabelLayer(layer: HTMLElement | null) {
    this.labelLayer = layer;
    this.refreshLabels();
  }

  /** Re-reads `[data-tier]` label elements rendered by React and measures them once. */
  refreshLabels() {
    const layer = this.labelLayer;
    if (layer === null) {
      this.tierLabels = [];
      this.leaderSvg?.remove();
      this.leaderSvg = null;
      return;
    }
    const previous = this.tierLabels.length;
    this.tierLabels = Array.from(layer.querySelectorAll<HTMLElement>('[data-tier]')).flatMap((el): TierLabelEntry[] => {
      const kind = el.dataset.tier;
      const id = el.dataset.id;
      if (id === undefined || (kind !== 'dispatch' && kind !== 'governorate' && kind !== 'delegation' && kind !== 'sector' && kind !== 'poste' && kind !== 'building')) return [];
      return [{ el, kind, id, w: 0, h: 0, transform: '', opacity: -1, shown: el.style.visibility === 'visible' }];
    });
    if (this.leaderSvg === null || this.tierLabels.length > previous) this.buildLeaders(Math.max(12, this.tierLabels.length + 4));
    this.hudObserver ??= new ResizeObserver(() => this.measureHud());
    this.hudObserver.disconnect();
    layer.parentElement?.querySelectorAll('.map-hud').forEach((el) => this.hudObserver?.observe(el));
    this.measureLabels();
  }

  private measureLabels() {
    for (const label of this.tierLabels) {
      label.w = label.el.offsetWidth;
      label.h = label.el.offsetHeight;
    }
    this.measureHud();
  }

  zoomBy(factor: number) {
    this.flight.cancel();
    this.logD.goal += Math.log(factor);
    this.clampGoals();
  }

  setFlat(flat: boolean) {
    this.flat = flat;
    this.polar.goal = flat ? 0.04 : TIER_POLAR[this.tier.level];
    if (flat) this.az.goal = Math.round(this.az.goal / (Math.PI * 2)) * Math.PI * 2;
  }

  /** Moves the ladder: plans the flight (or waits for the level's data), resets the crossfade clock. */
  setTier(state: TierState) {
    const now = performance.now();
    this.tier = state;
    this.tierHover = null;
    this.hoverZone = -1;
    this.hoverGov = -1;
    this.tierLayer.setHover(null);
    this.diorama?.setHover(null);
    const backbone = this.backbone?.uniforms.uHighlight;
    if (backbone !== undefined) backbone.value = -1;
    // Capture the live blend as the new "from" of every fade.
    this.govMeshes.forEach((mesh, i) => {
      this.govFrom[i]?.top.copy(mesh.material[0]?.color ?? tmpColor);
      this.govFrom[i]?.side.copy(mesh.material[1]?.color ?? tmpColor);
    });
    for (const slab of this.regionSlabs) {
      slab.from.top.copy(slab.mesh.material[0]?.color ?? tmpColor);
      slab.from.side.copy(slab.mesh.material[1]?.color ?? tmpColor);
    }
    for (const fader of [this.national, this.regional]) if (fader !== null) fader.from = fader.value;
    if (this.national !== null) this.national.goal = this.nationalGoal(state.level);
    this.syncRegional();
    if (this.regional !== null) {
      this.regional.from = this.regional.value;
      this.regional.goal = state.level === 2 && this.regionalId === state.dispatchId ? 1 : 0;
    }
    this.tierLayer.setLevel(state.level);
    this.dioramaFrom = this.diorama === null ? 0 : this.dioramaFrom + (this.dioramaGoal - this.dioramaFrom) * this.morph(now);
    this.dioramaGoal = state.level === 5 && this.diorama?.sectorId === state.sectorId ? 1 : 0;
    this.updateGovGoals();
    this.phase = { start: now, duration: 0, pending: true, pendingSince: now, swapped: false, labelStart: this.labelOpacity };
    this.flyToTier();
  }

  setGovernorateDetail(detail: GovernorateDetail | null) {
    if (detail === null) {
      if (this.loaded.gov !== '') this.clearPending.gov = true;
      return;
    }
    this.clearPending.gov = false;
    const id = detail.governorate.governorateId;
    if (id === this.loaded.gov) return;
    const region = this.regions.get(id);
    if (region === undefined) return;
    this.loaded = { gov: id, del: '', sec: '' };
    this.tierLayer.setGovernorate(detail, region.gov, region.station);
    this.tierLayer.setLevel(this.tier.level);
    this.retryTier();
  }

  setDelegationDetail(detail: DelegationDetail | null) {
    if (detail === null) {
      if (this.loaded.del !== '') this.clearPending.del = true;
      return;
    }
    this.clearPending.del = false;
    const id = detail.delegation.id;
    if (id === this.loaded.del) return;
    if (this.tierLayer.cellOf('delegation', id) === null) return;
    this.loaded.del = id;
    this.loaded.sec = '';
    this.tierLayer.setDelegation(detail);
    this.tierLayer.setLevel(this.tier.level);
    this.retryTier();
  }

  setSectorView(view: SectorStreetView | null) {
    if (view === null) {
      if (this.diorama !== null) this.clearPending.sec = true;
      return;
    }
    this.clearPending.sec = false;
    if (view.sector.id === this.loaded.sec && this.diorama !== null) return;
    const cell = this.tierLayer.cellOf('sector', view.sector.id);
    if (cell === null) return;
    this.diorama?.dispose();
    this.loaded.sec = view.sector.id;
    this.diorama = new StreetDiorama(
      {
        palette: () => this.palette,
        flowTubes: (paths, radius, dash) => this.flowTubes(paths, radius, dash),
        forget: (material) => this.flows.delete(material),
      },
      view,
      cell.center,
      cell.topY,
    );
    this.tierGroup.add(this.diorama.group);
    this.diorama.setSelected(this.selectedBuilding);
    if (this.incident !== null) this.diorama.setIncident(this.incident.buildingId, this.incident.state);
    this.dioramaFrom = 0;
    this.dioramaGoal = this.tier.level === 5 && this.tier.sectorId === view.sector.id ? 1 : 0;
    this.diorama.setFade(0);
    this.renderer.compile(this.scene, this.camera);
    this.retryTier();
  }

  setSelectedBuilding(id: NodeId | null) {
    this.selectedBuilding = id;
    this.diorama?.setSelected(id);
  }

  /** Highlights the building standing in for an incident's home (deep links). */
  setIncidentBuilding(id: NodeId | null, state: NodeState) {
    this.incident = id === null ? null : { buildingId: id, state };
    this.diorama?.setIncident(id, state);
  }

  private retryTier() {
    if (this.phase.pending) this.flyToTier();
  }

  private govIndexOfRegion(id: NodeId | null): number {
    return id === null ? -1 : (this.regions.get(id)?.gov ?? -1);
  }

  private boxOfGovs(govs: readonly number[]): Box2 | null {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const g of govs) {
      for (const ring of GOVERNORATES[g]?.rings ?? []) {
        const b = ringBounds(ring);
        minX = Math.min(minX, b.minX);
        maxX = Math.max(maxX, b.maxX);
        minZ = Math.min(minZ, b.minZ);
        maxZ = Math.max(maxZ, b.maxZ);
      }
    }
    return Number.isFinite(minX) ? { minX, maxX, minZ, maxZ } : null;
  }

  /* ------------------------------------------------------------- Framing */
  /** Free screen rectangle (px) left by the HUD panels: framing centres targets inside it. */
  private computeFree() {
    const W = this.width;
    const H = this.height;
    let l = 0;
    let t = 0;
    let r = W;
    let b = H;
    const corners: { l: number; t: number; r: number; b: number }[] = [];
    for (const rect of this.hudRects) {
      const tall = rect.b - rect.t > H * 0.4;
      const narrow = rect.r - rect.l < W * 0.45;
      if (tall && rect.r < W * 0.45) l = Math.max(l, rect.r);
      else if (tall && rect.l > W * 0.55) r = Math.min(r, rect.l);
      // A corner panel can be cleared either by a top/bottom inset or by a side inset; framing picks per target.
      else if (narrow && (rect.b < H * 0.45 || rect.t > H * 0.55)) corners.push(rect);
      else if (rect.t < H * 0.25 && rect.b < H * 0.45) t = Math.max(t, rect.b);
    }
    this.free = { l, t, r, b };
    this.freeCorners = corners;
  }

  /** Free rectangles to try: every way of clearing the corner panels (top/bottom or side). */
  private freeOptions(): { l: number; t: number; r: number; b: number }[] {
    const W = this.width;
    const H = this.height;
    const corners = this.freeCorners.slice(0, 4);
    const options: { l: number; t: number; r: number; b: number }[] = [];
    for (let mask = 0; mask < 1 << corners.length; mask += 1) {
      let { l, t, r, b } = this.free;
      corners.forEach((rect, i) => {
        const side = (mask >> i) & 1;
        const leftSide = (rect.l + rect.r) / 2 < W / 2;
        if (side === 1) {
          if (leftSide) l = Math.max(l, rect.r);
          else r = Math.min(r, rect.l);
        } else if (rect.b < H / 2) t = Math.max(t, rect.b);
        else b = Math.min(b, rect.t);
      });
      if (r - l >= W * 0.35 && b - t >= H * 0.4) options.push({ l, t, r, b });
    }
    if (options.length === 0) options.push({ l: 0, t: 0, r: W, b: H });
    return options;
  }

  /** Pose that frames a world box (plus a height) inside the free HUD rectangle at the given tilt. */
  private framePose(box: Box2, polar: number, extraH: number, margin: number, groundY = BASE_HEIGHT): CameraPose {
    // Exact perspective fit: a probe camera is placed, the box's eight corners are projected, and
    // distance and centre are corrected until the projection fills the free rectangle (the near,
    // foreshortened edge of a tilted view included). Each way of clearing the corner panels is tried
    // and the one that lets the target come closest wins.
    let best: CameraPose | null = null;
    for (const option of this.freeOptions()) {
      const pose = this.fitInto(box, polar, extraH, margin, groundY, option);
      if (best === null || pose.logD < best.logD) best = pose;
    }
    return best ?? this.fitInto(box, polar, extraH, margin, groundY, { l: 0, t: 0, r: this.width, b: this.height });
  }

  private fitInto(box: Box2, polar: number, extraH: number, margin: number, groundY: number, f: { l: number; t: number; r: number; b: number }): CameraPose {
    const W = this.width;
    const H = this.height;
    const probe = this.probeCamera;
    probe.fov = FOV;
    probe.aspect = this.camera.aspect;
    const tan = Math.tan(MathUtils.degToRad(FOV / 2));
    const fx0 = (f.l / W) * 2 - 1;
    const fx1 = (f.r / W) * 2 - 1;
    const fy0 = 1 - (f.b / H) * 2;
    const fy1 = 1 - (f.t / H) * 2;
    const sinP = Math.sin(polar);
    const cosP = Math.cos(polar);
    let cx = (box.minX + box.maxX) / 2;
    let cz = (box.minZ + box.maxZ) / 2;
    let d = MathUtils.clamp(Math.max(box.maxX - box.minX, box.maxZ - box.minZ, extraH) / tan, MIN_DIST * 2, MAX_DIST);
    const corner = tmpFit;
    for (let iter = 0; iter < 10; iter += 1) {
      probe.near = Math.max(0.001, d * 0.01);
      probe.far = d * 40 + 600;
      probe.position.set(cx, groundY + d * cosP, cz + d * sinP);
      probe.lookAt(cx, groundY, cz);
      probe.updateProjectionMatrix();
      probe.updateMatrixWorld();
      let nx0 = Infinity;
      let nx1 = -Infinity;
      let ny0 = Infinity;
      let ny1 = -Infinity;
      let behind = false;
      for (let i = 0; i < 8; i += 1) {
        corner.set(i & 1 ? box.maxX : box.minX, groundY + (i & 2 ? extraH : 0), i & 4 ? box.maxZ : box.minZ).project(probe);
        if (corner.z >= 1) behind = true;
        nx0 = Math.min(nx0, corner.x);
        nx1 = Math.max(nx1, corner.x);
        ny0 = Math.min(ny0, corner.y);
        ny1 = Math.max(ny1, corner.y);
      }
      if (behind) {
        d = Math.min(MAX_DIST, d * 1.6);
        continue;
      }
      const scale = Math.max(((nx1 - nx0) * margin) / (fx1 - fx0), ((ny1 - ny0) * margin) / (fy1 - fy0));
      // Re-centre: one NDC unit spans d·tan·aspect across and d·tan / cos(polar) along the ground.
      cx += ((nx0 + nx1) / 2 - (fx0 + fx1) / 2) * d * tan * probe.aspect;
      cz -= (((ny0 + ny1) / 2 - (fy0 + fy1) / 2) * d * tan) / Math.max(0.35, cosP);
      d = MathUtils.clamp(d * scale, MIN_DIST * 2, MAX_DIST);
      if (Math.abs(scale - 1) < 0.004) break;
    }
    return { x: cx, z: cz, logD: Math.log(d), az: 0, polar };
  }

  /** Exact arrival pose of a level, or `null` while its data (tiles, street view) is not built yet. */
  private tierPose(state: TierState): CameraPose | null {
    const polar = this.flat ? 0.04 : TIER_POLAR[state.level];
    let box: Box2 | null = null;
    let extraH = 0;
    let margin = 1.08;
    let groundY = BASE_HEIGHT;
    if (state.level === 1) {
      box = { minX: COUNTRY_BOUNDS.minX, maxX: COUNTRY_BOUNDS.maxX, minZ: COUNTRY_BOUNDS.minZ, maxZ: COUNTRY_BOUNDS.maxZ };
      margin = 1.04;
    } else if (state.level === 2) {
      box = state.dispatchId === null ? null : this.boxOfGovs(this.dispatchGovs.get(state.dispatchId) ?? []);
      margin = 1.18;
    } else if (state.level === 3) {
      const gov = this.govIndexOfRegion(state.governorateId);
      box = gov === -1 ? null : this.boxOfGovs([gov]);
      if (gov !== -1) groundY = this.topOf(gov) + this.tierLayer.groundOffset(3);
      margin = 1.12;
    } else if (state.level === 4) {
      const cell = state.delegationId === null ? null : this.tierLayer.cellOf('delegation', state.delegationId);
      box = cell === null ? null : cell.bounds;
      const gov = this.govIndexOfRegion(state.governorateId);
      if (gov !== -1) groundY = this.topOf(gov) + this.tierLayer.groundOffset(4);
      margin = 1.2;
    } else {
      const ready = this.diorama !== null && this.diorama.sectorId === state.sectorId;
      if (!ready || this.diorama === null) return null;
      const bounds = this.diorama.getBounds();
      box = bounds;
      extraH = bounds.maxH;
      groundY = bounds.topY;
      margin = 1.06;
    }
    return box === null ? null : this.framePose(box, polar, extraH, margin, groundY);
  }

  /** Starts the flight once the target level's pose is exact (otherwise stays pending). */
  private flyToTier() {
    const pose = this.tierPose(this.tier);
    if (pose === null) return;
    const now = performance.now();
    const [lo, hi] = TIER_BAND[this.tier.level];
    this.tierBand = [pose.logD + Math.log(lo), pose.logD + Math.log(hi)];
    const d = Math.exp(pose.logD);
    const tan = Math.tan(MathUtils.degToRad(FOV / 2));
    const reachX = d * tan * this.camera.aspect * 0.9;
    const reachZ = d * tan * 1.2;
    this.panBox = this.tier.level === 1 ? { minX: COUNTRY_BOUNDS.minX - BOUNDS_PAD, maxX: COUNTRY_BOUNDS.maxX + BOUNDS_PAD, minZ: COUNTRY_BOUNDS.minZ - BOUNDS_PAD, maxZ: COUNTRY_BOUNDS.maxZ + BOUNDS_PAD } : { minX: pose.x - reachX, maxX: pose.x + reachX, minZ: pose.z - reachZ, maxZ: pose.z + reachZ };
    const from: CameraPose = { x: this.tx.x, z: this.tz.x, logD: this.logD.x, az: this.az.x, polar: this.polar.x };
    const flying = this.flight.start(from, pose, now, this.reducedMotion);
    if (!flying) this.applyPose(pose);
    else {
      this.tx.goal = pose.x;
      this.tz.goal = pose.z;
      this.logD.goal = pose.logD;
      this.polar.goal = pose.polar;
    }
    const wasPending = this.phase.pending;
    // A flight that waited on data keeps the labels-out time already spent.
    const pendingMs = wasPending ? now - this.phase.pendingSince : 0;
    this.phase.pending = false;
    this.phase.start = now - Math.min(pendingMs, 200);
    this.phase.duration = flying ? this.flight.duration : 0;
  }

  /** Geometry morph (0–1) of the current crossfade at `now`. */
  private morph(now: number): number {
    if (this.phase.pending) return 0;
    if (this.phase.duration <= 0) return 1;
    return phasesAt(MathUtils.clamp((now - this.phase.start) / this.phase.duration, 0, 1)).morph;
  }

  private flowTube(points: readonly Vector3[], radius: number, tone: FlowTone, smooth: boolean): { geometry: BufferGeometry; length: number } | null {
    if (points.length < 2) return null;
    let curve: Curve<Vector3>;
    if (smooth) curve = new CatmullRomCurve3([...points], false, 'centripetal', 0.3);
    else {
      const path = new CurvePath<Vector3>();
      for (let i = 1; i < points.length; i += 1) {
        const a = points[i - 1];
        const b = points[i];
        if (a !== undefined && b !== undefined && a.distanceTo(b) > 1e-6) path.add(new LineCurve3(a, b));
      }
      if (path.curves.length === 0) return null;
      curve = path;
    }
    const length = curve.getLength();
    const segments = smooth ? 10 : Math.max(4, points.length * 3);
    return { geometry: tagFlow(new TubeGeometry(curve, segments, radius, 5, false), tone, -1, -1, length), length };
  }

  /** Merged flow tubes for the street diorama (conductors, service drops). */
  private flowTubes(paths: readonly { readonly points: readonly Vector3[]; readonly tone: DioramaTone; readonly smooth?: boolean }[], radius: number, dashKm: number) {
    const geometries = paths.flatMap((p) => {
      const tube = this.flowTube(p.points, radius, p.tone, p.smooth === true);
      return tube === null ? [] : [tube.geometry];
    });
    if (geometries.length === 0) return null;
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (merged === null) return null;
    const material = flowMaterial(dashKm);
    this.addFlow(material);
    const object = new Mesh(merged, material);
    object.raycast = () => undefined;
    object.renderOrder = 3;
    return { object, material };
  }

  /** L3/L4 feeder tube (tierLayer). */
  private tierFlowTube(points: readonly Vector3[], radius: number, tone: TierFlowTone) {
    const [p0, p1, p2] = points;
    if (p0 === undefined || p1 === undefined || p2 === undefined) return null;
    const curve = new QuadraticBezierCurve3(p0, p1, p2);
    const geometry = tagFlow(new TubeGeometry(curve, 28, radius, 5, false), tone, -1, -1, curve.getLength());
    const material = flowMaterial(Math.max(0.04, curve.getLength() * 0.1));
    this.addFlow(material);
    const object = new Mesh(geometry, material);
    object.raycast = () => undefined;
    object.renderOrder = 3;
    return { object, material };
  }

  private applyPose(pose: CameraPose) {
    this.tx.set(pose.x);
    this.tz.set(pose.z);
    this.logD.set(pose.logD);
    this.az.set(pose.az);
    this.polar.set(pose.polar);
  }

  /** Pan stays near the framed level, wheel zoom inside the level's band, tilt strictly above the ground. */
  private clampGoals() {
    const box = this.panBox;
    this.tx.goal = MathUtils.clamp(this.tx.goal, box.minX, box.maxX);
    this.tz.goal = MathUtils.clamp(this.tz.goal, box.minZ, box.maxZ);
    this.logD.goal = MathUtils.clamp(this.logD.goal, Math.max(Math.log(MIN_DIST), this.tierBand[0]), Math.min(Math.log(MAX_DIST), this.tierBand[1]));
    this.polar.goal = MathUtils.clamp(this.polar.goal, 0.02, 1.2);
  }

  /* ------------------------------------------------------------- Input */
  private readonly onContextMenu = (event: Event) => event.preventDefault();

  private readonly onPointerDown = (event: PointerEvent) => {
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, button: event.button, mod: event.shiftKey || event.ctrlKey || event.metaKey || event.altKey });
    this.pinch = null;
    this.container.focus({ preventScroll: true });
  };

  /** A drag takes the camera over from a flight (the crossfade clock keeps running). */
  private grab() {
    if (!this.flight.active) return;
    this.flight.cancel();
    this.tx.goal = this.tx.x;
    this.tz.goal = this.tz.x;
    this.logD.goal = this.logD.x;
    this.az.goal = this.az.x;
    this.polar.goal = this.polar.x;
  }

  private readonly onPointerMove = (event: PointerEvent) => {
    const pointer = this.pointers.get(event.pointerId);
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (pointer === undefined) {
      if (event.pointerType === 'mouse') this.pendingHover = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      return;
    }
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (this.pointers.size >= 2) {
      this.grab();
      this.handlePinch();
      return;
    }
    if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) < 4) return;
    this.grab();
    this.clearHover();
    if (pointer.button === 2 || pointer.mod) {
      this.az.goal -= dx * 0.0055;
      this.polar.goal += dy * 0.004;
      if (this.polar.goal > 0.06) this.flat = false;
    } else {
      this.pan(dx, dy);
    }
    this.clampGoals();
  };

  private pan(dx: number, dy: number) {
    const d = Math.exp(this.logD.x);
    const wpp = (2 * d * Math.tan(MathUtils.degToRad(FOV / 2))) / this.height;
    const az = this.az.x;
    const forwardScale = 1 / Math.max(0.4, Math.cos(this.polar.x));
    this.tx.goal += -Math.cos(az) * dx * wpp - Math.sin(az) * dy * wpp * forwardScale;
    this.tz.goal += Math.sin(az) * dx * wpp - Math.cos(az) * dy * wpp * forwardScale;
  }

  private handlePinch() {
    const [a, b] = [...this.pointers.values()];
    if (a === undefined || b === undefined) return;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    if (this.pinch !== null && dist > 0) {
      this.logD.goal -= Math.log(dist / Math.max(1, this.pinch.dist));
      this.az.goal -= angle - this.pinch.angle;
      this.pan(midX - this.pinch.midX, midY - this.pinch.midY);
      this.clampGoals();
    }
    this.pinch = { dist, angle, midX, midY };
  }

  private readonly onPointerUp = (event: PointerEvent) => {
    const pointer = this.pointers.get(event.pointerId);
    this.pointers.delete(event.pointerId);
    if (this.renderer.domElement.hasPointerCapture(event.pointerId)) this.renderer.domElement.releasePointerCapture(event.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (pointer === undefined || event.type === 'pointercancel') return;
    const moved = Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY);
    if (moved < 5 && pointer.button === 0 && this.pointers.size === 0) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const target = this.pickTier(event.clientX - rect.left, event.clientY - rect.top);
      if (target !== null) this.callbacks.onTierPick(target);
      else if (this.tier.level > 1) this.callbacks.onBackdrop();
    }
  };

  private readonly onPointerLeave = () => {
    this.pendingHover = null;
    this.clearHover();
  };

  private readonly onWheel = (event: WheelEvent) => {
    event.preventDefault();
    this.grab();
    this.clearHover();
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * this.height : event.deltaY;
    const before = this.logD.goal;
    this.logD.goal = before + MathUtils.clamp(delta, -90, 90) * 0.0011;
    this.clampGoals();
    // Zoom about the point under the cursor.
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ground = this.groundPoint(event.clientX - rect.left, event.clientY - rect.top);
    if (ground !== null) {
      const k = 1 - Math.exp(this.logD.goal - before);
      this.tx.goal += (ground.x - this.tx.goal) * k;
      this.tz.goal += (ground.z - this.tz.goal) * k;
    }
    this.clampGoals();
  };

  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== this.container) return;
    const step = 80;
    const handled = (() => {
      switch (event.key) {
        case 'ArrowLeft':
          this.pan(step, 0);
          return true;
        case 'ArrowRight':
          this.pan(-step, 0);
          return true;
        case 'ArrowUp':
          this.pan(0, step);
          return true;
        case 'ArrowDown':
          this.pan(0, -step);
          return true;
        case '+':
        case '=':
          this.logD.goal -= 0.45;
          return true;
        case '-':
        case '_':
          this.logD.goal += 0.45;
          return true;
        default:
          return false;
      }
    })();
    if (!handled) return;
    event.preventDefault();
    this.grab();
    this.clampGoals();
  };

  private groundPoint(x: number, y: number): Vector3 | null {
    this.raycaster.setFromCamera(tmpNdc.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    return this.raycaster.ray.intersectPlane(tmpPlane.set(UP, -this.ty.x), tmpLabel);
  }

  /* ------------------------------------------------------------- Picking */
  private pickTier(x: number, y: number): TierTarget | null {
    this.raycaster.setFromCamera(tmpNdc.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    const level = this.tier.level;
    if (level === 5) {
      const id = this.diorama?.pick(this.raycaster) ?? null;
      return id === null ? null : { kind: 'building', id };
    }
    if (level >= 3) {
      const hit = this.tierLayer.pick(this.raycaster, level);
      if (hit !== null || level === 4) return hit;
    }
    // Only what is drawn is pickable: merged slabs, or the governorates of the split region.
    const visible: Object3D[] = [...this.regionSlabs.map((slab) => slab.mesh), ...this.govMeshes].filter((mesh) => mesh.visible);
    const hit = this.raycaster.intersectObjects(visible, false)[0];
    const data = hit?.object.userData as { gov?: number; zone?: number } | undefined;
    if (data?.zone !== undefined) {
      const id = DISPATCH_REGION_IDS[data.zone];
      return id === undefined || (level === 2 && id === this.tier.dispatchId) ? null : { kind: 'dispatch', id };
    }
    const gov = data?.gov;
    if (gov === undefined) return null;
    const zone = this.zoneIdOf(gov);
    if (level === 1) return zone === null ? null : { kind: 'dispatch', id: zone };
    if (level === 2 && zone !== this.tier.dispatchId) return zone === null ? null : { kind: 'dispatch', id: zone };
    // L2: a governorate of the active region; L3: a neighbouring governorate.
    const region = this.regionByGov.get(gov);
    if (region === undefined || (level === 3 && region.node.id === this.tier.governorateId)) return null;
    return { kind: 'governorate', id: region.node.id };
  }

  private hoverTier(x: number, y: number) {
    const hit = this.pickTier(x, y);
    const key = hit === null ? '' : `${hit.kind}:${hit.id}`;
    const prev = this.tierHover === null ? '' : `${this.tierHover.kind}:${this.tierHover.id}`;
    if (key === prev) return;
    this.tierHover = hit;
    this.hoverZone = hit?.kind === 'dispatch' && this.tier.level === 1 ? DISPATCH_REGION_IDS.findIndex((id) => id === hit.id) : -1;
    this.hoverGov = hit?.kind === 'governorate' ? this.govIndexOfRegion(hit.id) : -1;
    const highlight = this.backbone?.uniforms.uHighlight;
    if (highlight !== undefined) highlight.value = this.hoverZone;
    this.updateGovGoals();
    this.tierLayer.setHover(hit);
    this.diorama?.setHover(hit?.kind === 'building' ? hit.id : null);
    this.renderer.domElement.style.cursor = hit === null ? '' : 'pointer';
    if (this.hoverEnabled) this.callbacks.onTierHover(hit, x, y);
  }

  private clearHover() {
    if (this.tierHover === null) return;
    this.tierHover = null;
    this.hoverZone = -1;
    this.hoverGov = -1;
    const highlight = this.backbone?.uniforms.uHighlight;
    if (highlight !== undefined) highlight.value = -1;
    this.updateGovGoals();
    this.tierLayer.setHover(null);
    this.diorama?.setHover(null);
    this.renderer.domElement.style.cursor = '';
    this.callbacks.onTierHover(null, 0, 0);
  }

  /** Idle hover picking: ~25 Hz, skipped while the camera moves; React hears only about changes. */
  private processHover(now: number, moving: boolean) {
    const pending = this.pendingHover;
    if (pending === null || this.pointers.size > 0 || moving || now - this.lastHoverPick < HOVER_INTERVAL_MS) return;
    this.pendingHover = null;
    this.lastHoverPick = now;
    this.hoverTier(pending.x, pending.y);
  }

  /* ------------------------------------------------------------- Frame */
  private groundGov(x: number, z: number): number {
    const cache = this.groundCache;
    if (Math.abs(cache.x - x) > 0.05 || Math.abs(cache.z - z) > 0.05 || Number.isNaN(cache.x)) {
      const shape = governorateAt(x, z);
      cache.x = x;
      cache.z = z;
      cache.gov = shape === undefined ? -1 : GOVERNORATES.indexOf(shape);
    }
    return cache.gov;
  }

  /** Data removals wait until the crossfade has played out (old geometry fades instead of vanishing). */
  private flushClears() {
    if (this.clearPending.sec) {
      this.clearPending.sec = false;
      this.diorama?.dispose();
      this.diorama = null;
      this.loaded.sec = '';
    }
    if (this.clearPending.del) {
      this.clearPending.del = false;
      this.tierLayer.setDelegation(null);
      this.loaded.del = '';
    }
    if (this.clearPending.gov) {
      this.clearPending.gov = false;
      this.tierLayer.setGovernorate(null, -1, null);
      this.loaded = { gov: '', del: '', sec: '' };
    }
    if (this.regional !== null && this.regional.goal === 0 && this.tier.level !== 2) {
      this.scene.remove(this.regional.group);
      for (const { material } of this.regional.materials) if (material instanceof ShaderMaterial) this.flows.delete(material);
      disposeObject(this.regional.group);
      this.regional = null;
      this.regionalId = null;
    }
  }

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    if (!this.reducedMotion) this.time += dt;

    // Camera: flight (from the live pose) or exponential damping toward the goals.
    if (this.flight.active) {
      this.flight.sample(now, this.pose);
      this.tx.set(this.pose.x);
      this.tz.set(this.pose.z);
      this.logD.set(this.pose.logD);
      this.az.set(this.pose.az);
      this.polar.set(MathUtils.clamp(this.pose.polar, 0.02, 1.2));
    } else {
      this.tx.step(dt, DAMP_MOVE);
      this.tz.step(dt, DAMP_MOVE);
      this.logD.step(dt, DAMP_MOVE);
      this.az.step(dt, DAMP_TURN);
      this.polar.step(dt, DAMP_TURN);
    }

    // Crossfade phases (own clock: keeps playing if the user grabs the camera).
    let progress = 1;
    if (this.phase.pending) progress = 0;
    else if (this.phase.duration > 0) progress = MathUtils.clamp((now - this.phase.start) / this.phase.duration, 0, 1);
    const phases = phasesAt(progress);
    const morph = this.phase.pending ? 0 : phases.morph;
    if (!this.phase.swapped && !this.phase.pending && progress >= 0.5) {
      this.phase.swapped = true;
      this.callbacks.onLabelSwap();
    }
    if (this.phase.pending) this.labelOpacity = this.phase.labelStart * (1 - MathUtils.clamp((now - this.phase.pendingSince) / 200, 0, 1));
    else if (!this.phase.swapped) this.labelOpacity = Math.min(this.phase.labelStart, phases.labelsOut);
    else this.labelOpacity = this.phase.duration <= 0 ? 1 : phases.labelsIn;
    const settled = !this.phase.pending && progress >= 1 && !this.flight.active;
    if (settled) this.flushClears();

    // Ground under the target: the focused plateau (+ tile stack / diorama) below the national levels.
    const level = this.tier.level;
    let groundY: number;
    if (level === 5 && this.diorama !== null) groundY = this.diorama.getBounds().topY;
    else if (level >= 3) {
      const gov = this.govIndexOfRegion(this.tier.governorateId);
      groundY = (gov === -1 ? BASE_HEIGHT : this.topOf(gov)) + this.tierLayer.groundOffset(level);
    } else {
      const gov = this.groundGov(this.tx.x, this.tz.x);
      groundY = gov === -1 ? BASE_HEIGHT : this.liftedTop(gov);
    }
    this.ty.goal = groundY;
    this.ty.step(dt, this.flight.active ? 14 : 8);

    const d = Math.exp(this.logD.x);
    const polar = MathUtils.clamp(this.polar.x, 0.02, 1.2);
    const sinP = Math.sin(polar);
    // Never inside a plateau or a building: stay above the higher of the eased and goal ground.
    const plateauTop = Math.max(this.ty.x, this.ty.goal) + (level === 5 ? (this.diorama?.getBounds().maxH ?? 0) : 0);
    const camY = Math.max(this.ty.x + d * Math.cos(polar), plateauTop + Math.max(0.004, d * 0.06));
    this.camera.position.set(this.tx.x + d * sinP * Math.sin(this.az.x), camY, this.tz.x + d * sinP * Math.cos(this.az.x));
    this.camera.lookAt(this.tx.x, this.ty.x, this.tz.x);
    this.camera.near = Math.max(0.002, d * 0.02);
    this.camera.far = d * 40 + 600;
    this.camera.updateProjectionMatrix();
    const fog = this.scene.fog as Fog;
    fog.near = d * 3;
    fog.far = d * 28 + 300;
    this.sun.target.position.set(this.tx.x, 0, this.tz.x);
    this.sun.position.set(this.tx.x - 450, 1000, this.tz.x + 650);

    // Level layers follow the morph.
    this.applyFader(this.national, morph);
    this.applyFader(this.regional, morph);
    this.tierLayer.update(morph);
    if (this.diorama !== null) {
      this.diorama.setFade(this.dioramaFrom + (this.dioramaGoal - this.dioramaFrom) * morph);
      this.diorama.animate(this.time, this.reducedMotion);
    }
    for (const material of this.flows) {
      const uniform = material.uniforms.uTime;
      if (uniform !== undefined) uniform.value = this.time * 0.6;
    }
    if (this.borderMarkers !== null && !this.reducedMotion) {
      // Interconnection markers breathe gently.
      (this.borderMarkers.material as MeshBasicMaterial).opacity = (this.national?.value ?? 0) * (0.65 + 0.35 * Math.sin(this.time * 2));
    }

    // Progressive split: slabs and governorate plateaus swap at mid-morph (same footprint and height).
    if (!this.phase.pending && (morph >= 0.5 || settled)) {
      const target = this.splitTarget();
      if (target !== this.shownSplit) {
        this.shownSplit = target;
        this.applySplit();
      }
    }
    // Plateau colours: morph during a flight, damp toward hover goals at rest; lifts are damped.
    const kc = 1 - Math.exp(-dt * 10);
    for (const slab of this.regionSlabs) {
      const [top, side] = slab.mesh.material;
      if (!settled && !this.reducedMotion) {
        top?.color.copy(slab.from.top).lerp(slab.goal.top, morph);
        side?.color.copy(slab.from.side).lerp(slab.goal.side, morph);
      } else {
        top?.color.lerp(slab.goal.top, kc);
        side?.color.lerp(slab.goal.side, kc);
      }
      slab.lift.goal = level === 1 && slab.zone === this.hoverZone ? HOVER_LIFT : 0;
      slab.lift.step(dt, this.reducedMotion ? 60 : 7);
      slab.mesh.position.y = slab.lift.x;
    }
    const zoneGovs = level === 2 && this.tier.dispatchId !== null ? this.dispatchGovs.get(this.tier.dispatchId) : undefined;
    this.govMeshes.forEach((mesh, i) => {
      const goal = this.govGoal[i];
      const from = this.govFrom[i];
      const lift = this.govLift[i];
      if (goal === undefined || from === undefined || lift === undefined) return;
      if (!settled && !this.reducedMotion) {
        mesh.material[0]?.color.copy(from.top).lerp(goal.top, morph);
        mesh.material[1]?.color.copy(from.side).lerp(goal.side, morph);
      } else {
        mesh.material[0]?.color.lerp(goal.top, kc);
        mesh.material[1]?.color.lerp(goal.side, kc);
      }
      const zone = this.govDispatch[i] ?? -1;
      lift.goal = level === 1 && zone !== -1 && zone === this.hoverZone ? HOVER_LIFT : zoneGovs?.includes(i) === true ? ACTIVE_LIFT + (i === this.hoverGov ? 0.9 : 0) : 0;
      lift.step(dt, this.reducedMotion ? 60 : 7);
      mesh.position.y = lift.x;
    });

    const moving = this.flight.active || this.pointers.size > 0 || this.tx.busy || this.tz.busy || this.logD.busy || this.az.busy || this.polar.busy;
    this.processHover(now, moving);
    this.renderer.render(this.scene, this.camera);
    this.placeTierLabels();
  };

  /* ------------------------------------------------------------- Labels */
  private hideTierLabel(label: TierLabelEntry) {
    if (!label.shown) return;
    label.shown = false;
    label.el.style.visibility = 'hidden';
  }

  /** World anchor (the real rendered top face) of a label. */
  private tierAnchor(label: TierLabelEntry, out: Vector3): boolean {
    if (label.kind === 'dispatch') {
      // Flush on the merged slab's top face, at the pole of its largest polygon.
      const a = this.dispatchAnchors.get(label.id);
      const slab = a === undefined ? undefined : this.slabOf(a.zone);
      if (a === undefined || slab === undefined) return false;
      out.set(a.x, slab.mesh.scale.y + slab.mesh.position.y + 0.02, a.z);
      return true;
    }
    if (label.kind === 'governorate') {
      const region = this.regions.get(label.id);
      if (region === undefined) return false;
      out.set(region.center[0], this.liftedTop(region.gov) + 0.02, region.center[1]);
      return true;
    }
    if (label.kind === 'poste' || label.kind === 'building') return this.diorama?.anchor(label.kind, label.id, out) ?? false;
    return this.tierLayer.anchor(label.kind, label.id, out);
  }

  /**
   * Labels: React renders only the current level's labels, the scene glues each to its true top face.
   * Plateau and tile labels centre on the polygon's visual centre; poste and building pills sit on
   * their roofs. Pills avoid the HUD and each other with a bounded vertical nudge (leader line back to
   * the anchor) and are hidden rather than overprinted. Opacity follows the flight's label phases.
   */
  private placeTierLabels() {
    const W = this.width;
    const H = this.height;
    const hud = this.hudRects;
    const shown = this.shownBoxes;
    shown.length = 0;
    const fade = Math.round(this.labelOpacity * 20) / 20;
    let leaders = 0;
    const collides = (l: number, t: number, r: number, b: number) =>
      l < 2 || t < 2 || r > W - 2 || b > H - 2 || shown.some((o) => l < o.r && r > o.l && t < o.b && b > o.t) || hud.some((o) => l < o.r && r > o.l && t < o.b && b > o.t);
    // Project every anchor first: sideways candidates push pills outward from the group's centre.
    const projected = this.projectedLabels;
    projected.length = 0;
    let sumX = 0;
    for (const label of this.tierLabels) {
      if (fade <= 0 || !this.tierAnchor(label, tmpLabel)) {
        this.hideTierLabel(label);
        continue;
      }
      tmpLabel.project(this.camera);
      if (tmpLabel.z >= 1 || Math.abs(tmpLabel.x) > 1.02 || Math.abs(tmpLabel.y) > 1.02) {
        this.hideTierLabel(label);
        continue;
      }
      const sx = ((tmpLabel.x + 1) / 2) * W;
      projected.push({ label, sx, sy: ((1 - tmpLabel.y) / 2) * H });
      sumX += sx;
    }
    const midX = projected.length === 0 ? W / 2 : sumX / projected.length;
    for (const { label, sx: ax, sy } of projected) {
      const flush = label.kind !== 'poste' && label.kind !== 'building';
      const pw = label.w + 4;
      const ph = label.h + 3;
      const step = ph + 3;
      const out = ax >= midX ? 1 : -1;
      const side = pw / 2 + 16;
      // Flush pills sit on their polygon's interior pole; only touching pills get a bounded
      // micro-nudge (half a pill, then one pill) with a short pin back to the anchor. The 7 L1
      // region pills may also step sideways so none is lost behind the HUD.
      const half = step / 2;
      const candidates: readonly (readonly [number, number])[] = !flush
        ? [[0, 0], [0, -step], [out * side, 0], [0, -2 * step], [-out * side, 0]]
        : label.kind === 'dispatch'
          ? [[0, 0], [0, -half], [0, half], [0, -step], [0, step], [out * side, 0], [-out * side, 0], [out * side, -step], [out * side, step]]
          : [[0, 0], [0, -half], [0, half], [0, -step], [0, step], [out * side * 0.6, 0], [-out * side * 0.6, 0]];
      let placed: readonly [number, number] | null = null;
      for (const c of candidates) {
        const cx = ax + c[0];
        const cy = flush ? sy + c[1] : sy - LABEL_LIFT - ph / 2 + c[1];
        if (!collides(cx - pw / 2, cy - ph / 2, cx + pw / 2, cy + ph / 2)) {
          placed = c;
          break;
        }
      }
      if (placed === null) {
        this.hideTierLabel(label);
        continue;
      }
      const sx = ax + placed[0];
      const cy = flush ? sy + placed[1] : sy - LABEL_LIFT - ph / 2 + placed[1];
      shown.push({ l: sx - pw / 2, t: cy - ph / 2, r: sx + pw / 2, b: cy + ph / 2 });
      const transform = `translate3d(${sx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      if (transform !== label.transform) {
        label.transform = transform;
        label.el.style.transform = transform;
      }
      if (fade !== label.opacity) {
        label.opacity = fade;
        label.el.style.opacity = String(fade);
      }
      if (!label.shown) {
        label.shown = true;
        label.el.style.visibility = 'visible';
      }
      if (placed[0] !== 0 || placed[1] !== 0 || !flush) this.drawLeader(leaders++, ax, sy, sx - label.w / 2, cy - label.h / 2, sx + label.w / 2, cy + label.h / 2, fade);
    }
    for (let i = leaders; i < this.leaderUsed; i += 1) this.leaderOff(i);
    this.leaderUsed = leaders;
  }

  private drawLeader(i: number, ax: number, ay: number, l: number, t: number, r: number, b: number, opacity: number) {
    const entry = this.leaders[i];
    if (entry === undefined) return;
    entry.line.setAttribute('x1', ax.toFixed(1));
    entry.line.setAttribute('y1', ay.toFixed(1));
    entry.line.setAttribute('x2', MathUtils.clamp(ax, l, r).toFixed(1));
    entry.line.setAttribute('y2', MathUtils.clamp(ay, t, b).toFixed(1));
    entry.dot.setAttribute('cx', ax.toFixed(1));
    entry.dot.setAttribute('cy', ay.toFixed(1));
    entry.line.style.opacity = String(opacity);
    entry.dot.style.opacity = String(opacity);
    entry.line.style.display = '';
    entry.dot.style.display = '';
  }

  private leaderOff(i: number) {
    const entry = this.leaders[i];
    if (entry === undefined) return;
    entry.line.style.display = 'none';
    entry.dot.style.display = 'none';
  }

  /** (Re)builds the leader-line overlay (one SVG, pooled lines and dots). */
  private buildLeaders(count: number) {
    this.leaderSvg?.remove();
    this.leaders = [];
    this.leaderUsed = 0;
    const layer = this.labelLayer;
    if (layer === null || layer.parentElement === null) {
      this.leaderSvg = null;
      return;
    }
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'map-leaders');
    svg.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < count; i += 1) {
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('class', 'map-leader-line');
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('class', 'map-leader-dot');
      dot.setAttribute('r', '2.5');
      line.style.display = 'none';
      dot.style.display = 'none';
      svg.append(line, dot);
      this.leaders.push({ line, dot });
    }
    layer.parentElement.insertBefore(svg, layer);
    this.leaderSvg = svg;
  }

  /** Live HUD rectangles in label-layer pixels (read on layout change, never per frame). */
  private measureHud() {
    const layer = this.labelLayer;
    this.hudRects = [];
    if (layer === null || layer.parentElement === null) return;
    const origin = layer.getBoundingClientRect();
    layer.parentElement.querySelectorAll<HTMLElement>('.map-hud').forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      this.hudRects.push({ l: rect.left - origin.left - 6, t: rect.top - origin.top - 6, r: rect.right - origin.left + 6, b: rect.bottom - origin.top + 6 });
    });
    this.computeFree();
  }
}
