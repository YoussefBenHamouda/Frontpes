/**
 * Three.js engine for the supervisor Grid Map: a sculptural 3D relief of
 * Tunisia only (no basemap, no tiles, no neighbouring countries).
 * ---------------------------------------------------------------------------
 *   National      24 extruded governorates (height ∝ feeder load), substation
 *                 towers with load-stress rings, and an elevated HV transmission
 *                 backbone (pylons + sagging spans) with directional flow pulses.
 *   Governorate   Focused governorate stays lit, others recede; a primary
 *                 substation yard, MV feeders (calm / amber stressed / blinking
 *                 fault) to each delegation transformer, delegation zone pads.
 *   Street        LV street feeders on poles, service drops into every house
 *                 (reverse-flow pulses from prosumers), instanced houses,
 *                 gabled roofs, angled PV, high-load bands, incident beacons.
 * Level layers cross-fade continuously with camera distance (no popping), the
 * camera is exponentially damped, and hover raycasts are throttled and paused
 * while the camera moves. No allocations or layout reads in the frame loop.
 * This module is only reached through a dynamic import, so `three` lives in its
 * own lazy chunk. Every colour comes from CSS tokens (mapTheme.ts); positions
 * come from the grid snapshot (`geo`, `feeder`, `block`).
 */
import {
  AdditiveBlending,
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CurvePath,
  CylinderGeometry,
  DirectionalLight,
  DynamicDrawUsage,
  ExtrudeGeometry,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineSegments,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NormalBlending,
  Object3D,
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
  type Material,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AreaNode, DelegationDetail, GovernorateDetail, GridSnapshot, HouseNode, NationalOverview, NodeId, NodeState, SectorStreetView } from '@/types';
import { NODE_STATES } from '@/types';
import { groupLabelPoint, ringBounds, ringCentroid } from './tierGeo';
import { TierLayer, type TierFlowTone } from './tierLayer';
import { boundaryDistance, COUNTRY_BOUNDS, GOVERNORATES, governorateAt, levelForDistance, project, type MapLevel, type XZ } from './mapGeo';
import { LEVEL_REGION_BELOW_KM, LEVEL_STREET_BELOW_KM, TIER_ROOT, type TierLevel, type TierState, type TierTarget } from './mapMeta';
import type { MapPalette } from './mapTheme';

/* ================================================================ Constants */
const FOV = 34;
const MIN_DIST = 0.12;
const MAX_DIST = 1900;
const BASE_HEIGHT = 3;
const LOAD_HEIGHT = 10;
const PLINTH = 3.5;
/** Plateau footprint scale around its interior centre, and the share of the gap the top bevel may use. */
const PLATEAU_INSET = 0.988;
const PLATEAU_INSET_GAP = 1 - PLATEAU_INSET;
/** Vertical share (of plateau height) of the top bevel. */
const BEVEL_V = 0.05;
const BOUNDS_PAD = 40;
const LEVEL_POLAR: Readonly<Record<MapLevel, number>> = { country: 0.58, region: 0.82, neighborhood: 0.98 };
const ALERT_STATES: ReadonlySet<NodeState> = new Set(['ai_anomaly', 'confirmed_fault', 'power_off', 'under_investigation']);
/** Load / rated capacity above which a feeder or substation reads as stressed. */
const STRESS_RATIO = 0.85;
/** Elevated HV line height above the plateau (km, strongly exaggerated so the backbone reads at national scale). */
const PYLON_H = 9;
/** LV pole height (km). */
const POLE_H = 0.009;
/** Camera damping speeds (1/s) for `1 - exp(-speed * dt)`. */
const DAMP_MOVE = 9;
const DAMP_TURN = 10;
/** Idle hover raycasts are throttled to ~25 Hz. */
const HOVER_INTERVAL_MS = 40;
/** A clicked incident's circuit pulses for this long (ms). */
const PULSE_MS = 9000;

/* House footprint (km). Lots are 34 m apart along the street, rows 32 m apart. */
const HOUSE_W = 0.02;
const HOUSE_D = 0.014;
const HOUSE_H = { standard: 0.0068, high_load: 0.0115, prosumer: 0.0075 } as const;
const ROOF_H = 0.0055;
const STREET_W = 0.011;
/** Street-level distribution transformer tank height (km); the hub label anchors on its top. */
const TRANSFORMER_H = 0.022;
/** Gap (px) between a label pill and its anchor point (the CSS `margin-top` of `.map-label`). */
const LABEL_LIFT = 6;
/** Region↔street dives run on one ~850 ms eased curve. */
const DIVE_MS = 850;

/** Flow colour slot: a node state, or a healthy-but-stressed asset (amber). */
type FlowTone = NodeState | 'stressed';
const STRESSED_INDEX = NODE_STATES.length;

export interface SceneHit {
  readonly nodeId: NodeId | null;
  readonly iso: string | null;
}

export interface SceneCallbacks {
  readonly onLevel: (level: MapLevel) => void;
  /** Camera came to rest after user navigation: the area it now frames. */
  readonly onSettle: (focusId: NodeId) => void;
  readonly onHover: (hit: SceneHit | null, x: number, y: number) => void;
  readonly onPick: (hit: SceneHit) => void;
  /** A click on empty space (or a non-target surface) below the national level: step out one level. */
  readonly onBackdrop?: () => void;
  /** Five-level ladder: a click landed on a dispatch zone, governorate, delegation, sector or building. */
  readonly onTierPick?: (target: TierTarget) => void;
  readonly onTierHover?: (target: TierTarget | null, x: number, y: number) => void;
}

/* ================================================================== Damper */
/**
 * Frame-rate-independent exponential damping toward a goal:
 * x += (goal − x) · (1 − e^(−speed·dt)). No overshoot, no jitter at any fps
 * (dt is clamped to 0.05 s by the frame loop).
 */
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

interface CameraPose {
  readonly x: number;
  readonly z: number;
  readonly logD: number;
  readonly az: number;
  readonly polar: number;
}

interface Flight {
  readonly from: CameraPose;
  readonly to: CameraPose;
  readonly bump: number;
  /** Pure zoom between adjacent tiers: the look-at point follows the distance (see `tick`). */
  readonly dive: boolean;
  readonly start: number;
  readonly duration: number;
  readonly report: NodeId | null;
}

/* =================================================================== Flow shader */
const FLOW_VERTEX = /* glsl */ `
attribute float aState;
attribute float aGroup;
attribute float aLen;
uniform vec3 uColors[7];
uniform float uFocus;
varying float vDist;
varying vec3 vColor;
varying float vDim;
varying float vFault;
void main() {
  vDist = uv.x * aLen;
  int s = int(aState + 0.5);
  vColor = uColors[s];
  vFault = (s == 2 || s == 3) ? 1.0 : 0.0;
  vDim = (uFocus < -0.5 || abs(aGroup - uFocus) < 0.5) ? 0.0 : 1.0;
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
void main() {
  // Directional energy pulses; fault circuits run faster and blink.
  float phase = fract(vDist / uDash - uTime * (1.0 + vFault * 1.6));
  float pulse = smoothstep(0.0, 0.18, phase) * (1.0 - smoothstep(0.32, 0.62, phase));
  float blink = 1.0 - vFault * 0.5 * (0.5 + 0.5 * sin(uTime * 16.0));
  vec3 color = mix(vColor, uGlow, pulse * 0.55 * (1.0 - vFault * 0.7));
  color = mix(color, uDimColor, vDim * 0.8);
  float alpha = uOpacity * (0.45 + 0.55 * pulse) * (1.0 - vDim * 0.65) * blink;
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

/** Healthy assets above STRESS_RATIO of their rated capacity read as stressed (amber). */
function stressOf(node: AreaNode): FlowTone {
  if (ALERT_STATES.has(node.state)) return node.state;
  const ratio = node.totalLoadKw !== null && node.capacityKw !== null && node.capacityKw > 0 ? node.totalLoadKw / node.capacityKw : 0;
  return ratio > STRESS_RATIO ? 'stressed' : 'normal';
}

/** Straight polyline as LineSegments-ready geometry with a 0→1 `uv.x` along its length. */
function polylineGeometry(points: readonly Vector3[]): { geometry: BufferGeometry; length: number } {
  let length = 0;
  const cumulative = [0];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (a !== undefined && b !== undefined) length += a.distanceTo(b);
    cumulative.push(length);
  }
  const segments = Math.max(0, points.length - 1);
  const positions = new Float32Array(segments * 6);
  const uvs = new Float32Array(segments * 4);
  for (let i = 0; i < segments; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (a === undefined || b === undefined) continue;
    positions.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
    const u0 = (cumulative[i] ?? 0) / Math.max(1e-9, length);
    const u1 = (cumulative[i + 1] ?? 0) / Math.max(1e-9, length);
    uvs.set([u0, 0, u1, 0], i * 4);
  }
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(positions, 3)).setAttribute('uv', new BufferAttribute(uvs, 2));
  return { geometry, length };
}

/** Adds the flow attributes to a geometry (one value per vertex). */
function tagFlow(geometry: BufferGeometry, state: FlowTone, group: number, lengthKm: number): BufferGeometry {
  const count = geometry.getAttribute('position').count;
  const fill = (value: number) => new BufferAttribute(new Float32Array(count).fill(value), 1);
  geometry.setAttribute('aState', fill(stateIndex(state)));
  geometry.setAttribute('aGroup', fill(group));
  geometry.setAttribute('aLen', fill(lengthKm));
  if (geometry.getAttribute('normal') !== undefined) geometry.deleteAttribute('normal');
  return geometry;
}

/* ================================================================ Scene data */
interface RegionInfo {
  readonly node: AreaNode;
  readonly gov: number;
  readonly center: XZ;
  readonly radius: number;
  readonly station: XZ;
  readonly stress: FlowTone;
}

interface HoodInfo {
  readonly node: AreaNode;
  readonly gov: number;
  readonly hub: XZ;
  readonly radius: number;
  /** Radius (km) of the delegation zone pad drawn at governorate level. */
  readonly zone: number;
}

interface HouseInfo {
  readonly node: HouseNode;
  readonly gov: number;
  readonly lot: XZ;
  readonly rotY: number;
  /** +1 when the street lies on the local +z side of the house. */
  readonly facing: number;
  readonly bodyH: number;
}

interface LabelEntry {
  readonly el: HTMLElement;
  readonly nodeId: NodeId;
  readonly show: MapLevel;
  readonly anchor: 'area' | 'station' | 'hub' | 'house';
  /** Houses: the delegation they belong to (street-level scoping). */
  readonly parent: NodeId | null;
  readonly gov: number;
  /** Measured once (refreshLabels), never read in the frame loop. */
  w: number;
  h: number;
  transform: string;
  opacity: number;
  shown: boolean;
}

/** A ladder label (React renders only the labels the current level allows; the scene positions them). */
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

/** Camera distance bands (km) per ladder level, as multiples of the level's framing distance. */
const TIER_BAND: Readonly<Record<TierLevel, readonly [number, number]>> = { 1: [0.8, 1.3], 2: [0.6, 1.5], 3: [0.55, 1.6], 4: [0.5, 1.7], 5: [0.6, 1.8] };
const TIER_POLAR: Readonly<Record<TierLevel, number>> = { 1: 0.58, 2: 0.72, 3: 0.82, 4: 0.92, 5: 0.99 };
/** Tunnel-free HV conductor radius per voltage class (km at national scale). */
const KV_RADIUS: Readonly<Record<number, number>> = { 400: 2.7, 225: 2.1, 150: 1.6, 90: 1.15 };

interface Layer {
  readonly object: Object3D;
  readonly level: MapLevel | 'region+country';
  readonly materials: readonly Material[];
  /** Opacity at full fade, per material. */
  readonly base: readonly number[];
  /** false: opacity is driven elsewhere (beacon rings). */
  readonly managed: boolean;
  fade: number;
}

interface StreetRun {
  readonly x: number;
  readonly z: number;
  readonly ax: number;
  readonly az: number;
  readonly y: number;
  readonly length: number;
}

/** Continuous level weights (0–1) derived from camera distance. */
interface LevelWeights {
  country: number;
  region: number;
  street: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

const tmpMatrix = new Matrix4();
const tmpLabel = new Vector3();
const tmpNdc = new Vector2();
const tmpPlane = new Plane();
const tmpQuat = new Quaternion();
const tmpQuat2 = new Quaternion();
const tmpPos = new Vector3();
const tmpScale = new Vector3();
const tmpColor = new Color();
const UP = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);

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

/* ================================================================== Engine */
export class GridScene {
  private readonly container: HTMLElement;
  private readonly callbacks: SceneCallbacks;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 1, 5000);
  private readonly raycaster = new Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private readonly reducedMotion: boolean;
  private palette: MapPalette;

  /* Static relief. */
  private readonly relief = new Group();
  private readonly govMeshes: Mesh<ExtrudeGeometry, MeshStandardMaterial[]>[] = [];
  private readonly govColor: { top: Color; side: Color; edge: Color }[] = [];
  private readonly govLift: Spring[] = [];
  private govHeights: number[] = GOVERNORATES.map(() => BASE_HEIGHT);
  private plinth: Mesh<ExtrudeGeometry, MeshStandardMaterial> | null = null;
  private shadow: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  private readonly hemi = new HemisphereLight();
  private readonly sun = new DirectionalLight();
  private readonly ambient = new AmbientLight();

  /* Data layers (rebuilt on snapshot change). */
  private dynamic = new Group();
  private layers: Layer[] = [];
  private layerByObject = new Map<Object3D, Layer>();
  private flowMaterials: ShaderMaterial[] = [];
  private snapshot: GridSnapshot | null = null;
  private regions = new Map<NodeId, RegionInfo>();
  private regionByGov = new Map<number, RegionInfo>();
  private hoods = new Map<NodeId, HoodInfo>();
  private houses = new Map<NodeId, HouseInfo>();
  private hoodOrder: NodeId[] = [];
  private houseOrder: NodeId[] = [];
  private substations: InstancedMesh | null = null;
  private stationRings: InstancedMesh | null = null;
  private stationRingTones: FlowTone[] = [];
  private pylons: InstancedMesh | null = null;
  private yardPads: InstancedMesh | null = null;
  private yardTanks: InstancedMesh | null = null;
  private yardRings: InstancedMesh | null = null;
  private zonePads: InstancedMesh | null = null;
  private zoneRings: InstancedMesh | null = null;
  private poles: InstancedMesh | null = null;
  private streetRuns = new Map<string, StreetRun>();
  private pulse: { mesh: Mesh<BufferGeometry, ShaderMaterial>; until: number } | null = null;
  private hoodDisks: InstancedMesh | null = null;
  private transformers: InstancedMesh | null = null;
  private houseBodies: InstancedMesh | null = null;
  private houseRoofs: InstancedMesh | null = null;
  private panels: InstancedMesh | null = null;
  private bands: InstancedMesh | null = null;
  private streets: InstancedMesh | null = null;
  /** Level-3 district dressing: ground pad + rim (clipped to the parent governorate), house plots, station compound, crossarms, lane lines. */
  private districtDress: InstancedMesh[] = [];
  private districtPads: InstancedMesh | null = null;
  private districtRims: InstancedMesh | null = null;
  private plotPads: InstancedMesh | null = null;
  private compounds: InstancedMesh | null = null;
  private cabinets: InstancedMesh | null = null;
  private crossarms: InstancedMesh | null = null;
  private laneLines: InstancedMesh | null = null;
  private beaconPins: { mesh: InstancedMesh; base: Matrix4[]; level: MapLevel; size: number }[] = [];
  private beaconRings: { mesh: InstancedMesh; base: Matrix4[]; level: MapLevel; size: number; material: MeshBasicMaterial }[] = [];
  private selection: Mesh<RingGeometry, MeshBasicMaterial>;

  /* Five-level ladder (national → dispatch zone → governorate → delegation → sector street view). */
  private readonly tierGroup = new Group();
  private tierLayer: TierLayer;
  private readonly tierFlowMaterials: ShaderMaterial[] = [];
  private overview: NationalOverview | null = null;
  private dispatchGovs = new Map<string, number[]>();
  private govDispatch: (string | null)[] = GOVERNORATES.map(() => null);
  private dispatchAnchors = new Map<string, { x: number; z: number; gov: number }>();
  private legacy = false;
  private tier: TierState = TIER_ROOT;
  private tierBand: readonly [number, number] = [0, Infinity];
  private tierPending = false;
  private tierHover: TierTarget | null = null;
  private hoverSet: ReadonlySet<number> = new Set();
  private tierLabels: TierLabelEntry[] = [];
  private loaded = { gov: '', del: '', sec: '' };
  private flightProgress = 1;

  /* Interaction state. */
  private readonly tx: Spring;
  private readonly tz: Spring;
  private readonly ty = new Spring(BASE_HEIGHT);
  private readonly logD: Spring;
  private readonly az = new Spring(0);
  private readonly polar = new Spring(LEVEL_POLAR.country);
  private flight: Flight | null = null;
  private level: MapLevel = 'country';
  private focusId: NodeId | null = null;
  private focusGov = -1;
  private hoverGov = -1;
  private hoverKey: string | null = null;
  private selectedHouse: NodeId | null = null;
  private stateFilter: ReadonlySet<NodeState> | null = null;
  private hoverEnabled = true;
  private flat = false;
  private lastReport: NodeId | null = null;
  private userMoved = false;
  private lastInput = 0;
  private pointers = new Map<number, { x: number; y: number; startX: number; startY: number; button: number; mod: boolean }>();
  private pinch: { dist: number; angle: number; midX: number; midY: number } | null = null;
  private pendingHover: { x: number; y: number } | null = null;
  private lastHoverPick = 0;
  private readonly weights: LevelWeights = { country: 1, region: 0, street: 0 };
  private groundCache = { x: Number.NaN, z: Number.NaN, gov: -1 };
  private readonly placed: { x: number; y: number; label: LabelEntry; rank: number }[] = [];
  private readonly shownBoxes: { l: number; t: number; r: number; b: number }[] = [];
  private hudRects: { l: number; t: number; r: number; b: number }[] = [];
  private hudObserver: ResizeObserver | null = null;
  private leaderSvg: SVGSVGElement | null = null;
  private leaders: { line: SVGLineElement; dot: SVGCircleElement }[] = [];
  private leaderUsed = 0;
  private labels: LabelEntry[] = [];
  private labelLayer: HTMLElement | null = null;
  private frame = 0;
  private lastTime = 0;
  private time = 0;
  private width = 1;
  private height = 1;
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
    this.scene.add(this.hemi, this.sun, this.sun.target, this.ambient, this.relief, this.dynamic, this.tierGroup);
    this.tierLayer = new TierLayer({
      group: this.tierGroup,
      palette: () => this.palette,
      topOf: (gov) => this.topOf(gov),
      flowTube: (points, radius, tone) => this.tierFlowTube(points, radius, tone),
    });
    this.sun.position.set(-0.45, 1, 0.65).multiplyScalar(1000);

    this.selection = new Mesh(new RingGeometry(0.75, 1, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.selection.visible = false;
    this.scene.add(this.selection);

    this.buildRelief();
    this.tx = new Spring(COUNTRY_BOUNDS.centerX);
    this.tz = new Spring(COUNTRY_BOUNDS.centerZ);
    this.logD = new Spring(Math.log(this.countryDistance()));

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.logD.set(Math.log(this.countryDistance()));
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
    this.tierLayer.dispose();
    disposeObject(this.scene);
    this.scene.clear();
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
  }

  /* ------------------------------------------------------------- Relief */
  private buildRelief() {
    const plinthShapes: Shape[] = [];
    const toShape = (ring: readonly XZ[], about: XZ | null, scale: number) => {
      const shape = new Shape();
      ring.forEach(([x, z], i) => {
        const px = about === null ? x : about[0] + (x - about[0]) * scale;
        const pz = about === null ? z : about[1] + (z - about[1]) * scale;
        if (i === 0) shape.moveTo(px, -pz);
        else shape.lineTo(px, -pz);
      });
      shape.closePath();
      return shape;
    };
    GOVERNORATES.forEach((gov, index) => {
      // Plinth: the full, un-inset outline (the dark recessed base every plateau stands on).
      plinthShapes.push(...gov.rings.map((ring) => toShape(ring, null, 1)));
      // Plateau: micro-inset around the interior centre + a small top bevel, so a dark channel
      // between neighbours marks every border at any angle (no ribbon meshes, no hairlines).
      const main = gov.rings.reduce<readonly XZ[]>((a, b) => (b.length > a.length ? b : a), gov.rings[0] ?? []);
      const shapes = gov.rings.map((ring) => toShape(ring, ring === main ? gov.label : ringCentroid(ring), PLATEAU_INSET));
      const bevel = Math.min(0.4, gov.radiusKm * PLATEAU_INSET_GAP * 0.45);
      const geometry = new ExtrudeGeometry(shapes, { depth: 1 - 2 * BEVEL_V, bevelEnabled: true, bevelThickness: BEVEL_V, bevelSize: bevel, bevelOffset: 0, bevelSegments: 2, curveSegments: 1 });
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(0, BEVEL_V, 0);
      const top = new MeshStandardMaterial({ roughness: 0.86, metalness: 0.02 });
      const side = new MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
      const mesh = new Mesh(geometry, [top, side]);
      mesh.scale.y = BASE_HEIGHT;
      mesh.userData = { gov: index };
      this.govMeshes.push(mesh);
      this.govColor.push({ top: new Color(), side: new Color(), edge: new Color() });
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
  }

  private shadowTexture(): CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx !== null) {
      const gradient = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
      gradient.addColorStop(0, this.palette.shadow);
      gradient.addColorStop(1, 'transparent');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 256, 256);
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }

  /* ------------------------------------------------------------- Palette */
  applyPalette(palette: MapPalette) {
    this.palette = palette;
    const fog = this.scene.fog as Fog;
    fog.color.set(palette.fog);
    this.hemi.color.set(palette.house);
    this.hemi.groundColor.set(palette.dimEdge);
    this.hemi.intensity = palette.dark ? 1.1 : 1.35;
    this.sun.intensity = palette.dark ? 1.7 : 2.1;
    this.ambient.intensity = palette.dark ? 0.35 : 0.25;
    this.plinth?.material.color.set(palette.plinth);
    if (this.shadow !== null) {
      this.shadow.material.map?.dispose();
      this.shadow.material.map = this.shadowTexture();
      this.shadow.material.needsUpdate = true;
    }
    this.selection.material.color.set(palette.glow);
    for (const material of this.flowMaterials) this.paintFlow(material);
    for (const material of this.tierFlowMaterials) this.paintFlow(material);
    this.tierLayer.applyPalette();
    if (this.pulse !== null) this.paintFlow(this.pulse.mesh.material);
    this.paintInstances();
    this.updateGovGoals(true);
  }

  /** Flow colours: node states, amber for stressed assets; glow is additive in dark mode. */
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
  setData(snapshot: GridSnapshot) {
    this.snapshot = snapshot;
    this.scene.remove(this.dynamic);
    disposeObject(this.dynamic);
    this.dynamic = new Group();
    this.scene.add(this.dynamic);
    this.layers = [];
    this.layerByObject.clear();
    this.flowMaterials = [];
    this.streetRuns.clear();
    this.clearPulse();
    this.beaconPins = [];
    this.beaconRings = [];
    this.regions.clear();
    this.regionByGov.clear();
    this.hoods.clear();
    this.houses.clear();

    const area = (id: NodeId): AreaNode | undefined => {
      const node = snapshot.nodes[id];
      return node !== undefined && node.level !== 'house' ? node : undefined;
    };

    // Regions and governorate heights.
    const regionNodes = Object.values(snapshot.nodes).filter((node): node is AreaNode => node.level === 'region');
    const maxLoad = Math.max(1, ...regionNodes.map((node) => node.totalLoadKw ?? 0));
    this.govHeights = GOVERNORATES.map(() => BASE_HEIGHT);
    for (const node of regionNodes) {
      const gov = GOVERNORATES.findIndex((shape) => shape.iso === node.isoCode);
      const shape = GOVERNORATES[gov];
      if (shape === undefined) continue;
      const station = node.feeder === undefined ? nodeXZ(node) : project(node.feeder.substationGeo.lng, node.feeder.substationGeo.lat);
      const info: RegionInfo = { node, gov, center: shape.label, radius: shape.radiusKm, station: station ?? shape.label, stress: stressOf(node) };
      this.regions.set(node.id, info);
      this.regionByGov.set(gov, info);
      this.govHeights[gov] = BASE_HEIGHT + LOAD_HEIGHT * Math.sqrt((node.totalLoadKw ?? 0) / maxLoad);
      for (const hoodId of node.childIds) {
        const hood = area(hoodId);
        const hub = hood === undefined ? undefined : nodeXZ(hood);
        if (hood === undefined || hub === undefined) continue;
        this.hoods.set(hood.id, { node: hood, gov, hub, radius: 0.08, zone: 1 });
        hood.childIds.forEach((houseId) => {
          const house = snapshot.nodes[houseId];
          if (house === undefined || house.level !== 'house') return;
          const lot = nodeXZ(house);
          if (lot === undefined) return;
          const bearing = MathUtils.degToRad(house.block?.bearingDeg ?? 0);
          const side = house.block?.side ?? 0;
          this.houses.set(house.id, {
            node: house,
            gov,
            lot,
            rotY: Math.PI / 2 - bearing,
            facing: side === 0 ? 1 : -1,
            bodyH: HOUSE_H[house.loadClass ?? (house.isProsumer ? 'prosumer' : 'standard')],
          });
        });
      }
    }
    this.govMeshes.forEach((mesh, i) => (mesh.scale.y = this.govHeights[i] ?? BASE_HEIGHT));
    // Hood radius = farthest lot from the hub.
    for (const house of this.houses.values()) {
      const parent = house.node.parentId === null ? undefined : this.hoods.get(house.node.parentId);
      if (parent === undefined) continue;
      const r = Math.hypot(house.lot[0] - parent.hub[0], house.lot[1] - parent.hub[1]);
      if (r > parent.radius) this.hoods.set(parent.node.id, { ...parent, radius: r });
    }
    // Delegation zone radius: ~0.42 × distance to the nearest sibling hub, 0.6–5 km.
    for (const hood of this.hoods.values()) {
      let nearest = 12;
      for (const other of this.hoods.values()) {
        if (other === hood || other.gov !== hood.gov) continue;
        nearest = Math.min(nearest, Math.hypot(other.hub[0] - hood.hub[0], other.hub[1] - hood.hub[1]));
      }
      // Clipped to the parent governorate: a zone can never overhang a neighbour.
      const parent = GOVERNORATES[hood.gov];
      const inset = parent === undefined ? Infinity : boundaryDistance(parent, hood.hub[0], hood.hub[1]) * 0.92;
      this.hoods.set(hood.node.id, { ...hood, zone: Math.max(0.12, Math.min(MathUtils.clamp(nearest * 0.42, 0.6, 5), inset)) });
    }
    this.hoodOrder = [...this.hoods.keys()];
    this.houseOrder = [...this.houses.keys()];

    if (this.focusId !== null) this.focusGov = this.govOf(this.focusId);
    this.buildNational();
    this.buildRegional();
    this.buildStreets();
    for (const material of this.flowMaterials) this.paintFlow(material);
    this.paintInstances();
    this.updateGovGoals(true);
    this.updateSelection();
    if (import.meta.env.DEV) this.assertHubOrigins();
    this.groundCache.x = Number.NaN;
    this.rebuildDispatch();
    // Compile every layer's shaders now so the first cross-fade never stalls the GPU.
    for (const layer of this.layers) layer.object.visible = true;
    this.renderer.compile(this.scene, this.camera);
  }

  /**
   * Dev check: the governorate-level hub marker, zone pad and every street-level piece of the district
   * (transformer, compound, ground pad) share one world (x, plateauTopY, z) origin.
   */
  private assertHubOrigins() {
    const pieces: [string, InstancedMesh | null][] = [
      ['hoodDisk', this.hoodDisks],
      ['zonePad', this.zonePads],
      ['transformer', this.transformers],
      ['compound', this.compounds],
      ['districtPad', this.districtPads],
    ];
    let worst = 0;
    this.hoodOrder.forEach((id, i) => {
      const hood = this.hoods.get(id);
      if (hood === undefined) return;
      const top = this.topOf(hood.gov);
      for (const [name, mesh] of pieces) {
        if (mesh === null) continue;
        mesh.getMatrixAt(i, tmpMatrix);
        tmpPos.setFromMatrixPosition(tmpMatrix);
        const dxz = Math.max(Math.abs(tmpPos.x - hood.hub[0]), Math.abs(tmpPos.z - hood.hub[1]));
        const dy = Math.abs(tmpPos.y - top);
        worst = Math.max(worst, dxz);
        // Street dressing sits ≤ 1 m above the plateau top (polygon-offset); the governorate-level zone disc is lifted 10 m for depth separation at 100 km range.
        if (dxz > 1e-4 || dy > (name === 'zonePad' ? 0.011 : 0.001)) console.error(`[grid] hub origin mismatch: ${hood.node.name} ${name} dxz=${dxz} dy=${dy}`);
      }
    });
    console.info(`[grid] hub / level-3 origin check: ${this.hoodOrder.length} districts, worst xz drift ${worst.toExponential(1)} km`);
  }

  private topOf(gov: number): number {
    return this.govHeights[gov] ?? BASE_HEIGHT;
  }

  /** Size factor for governorate-level hardware, so small governorates (Grand Tunis) are not crowded. */
  private hwScale(gov: number): number {
    return MathUtils.clamp((GOVERNORATES[gov]?.radiusKm ?? 70) / 70, 0.3, 1);
  }

  /** Registers a level layer: its materials become transparent once (no recompiles later) and fade with the level weight. */
  private addLayer(object: Object3D, level: Layer['level'], options: { base?: number; managed?: boolean } = {}) {
    this.dynamic.add(object);
    const material = (object as Partial<Mesh>).material as Material | Material[] | undefined;
    const materials = material === undefined ? [] : Array.isArray(material) ? material : [material];
    for (const item of materials) {
      item.transparent = true;
      if (!(item instanceof ShaderMaterial)) item.opacity = 0;
    }
    const layer: Layer = { object, level, materials, base: materials.map(() => options.base ?? 1), managed: options.managed ?? true, fade: 0 };
    this.layers.push(layer);
    this.layerByObject.set(object, layer);
  }

  private flowMesh(geometries: BufferGeometry[], dashKm: number, level: Layer['level'], lines = false) {
    if (geometries.length === 0) return;
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (merged === null) return;
    const material = flowMaterial(dashKm);
    const focus = material.uniforms.uFocus;
    if (focus !== undefined) focus.value = this.focusGov;
    this.flowMaterials.push(material);
    const object = lines ? new LineSegments(merged, material) : new Mesh(merged, material);
    object.raycast = () => undefined;
    object.renderOrder = 2;
    this.addLayer(object, level);
  }

  /** Plateau height under a world point (build time only). */
  private groundAtPoint(x: number, z: number): number {
    const shape = governorateAt(x, z);
    return shape === undefined ? BASE_HEIGHT : this.topOf(GOVERNORATES.indexOf(shape));
  }

  /**
   * National HV backbone: substation towers with load-stress rings, and each
   * substation linked to its two nearest neighbours by an elevated line hung
   * on pylons (sagging spans, ~24 km apart) carrying directional flow pulses.
   */
  private buildNational() {
    const regions = [...this.regions.values()];
    const station = new CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
    this.substations = new InstancedMesh(station, new MeshStandardMaterial({ roughness: 0.5, metalness: 0.1, emissiveIntensity: 0.35 }), Math.max(1, regions.length));
    this.substations.count = regions.length;
    this.stationRings = new InstancedMesh(new RingGeometry(0.66, 1, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ depthWrite: false }), Math.max(1, regions.length));
    this.stationRings.count = regions.length;
    this.stationRingTones = regions.map((region) => region.stress);
    regions.forEach((region, i) => {
      const top = this.topOf(region.gov);
      tmpMatrix.compose(tmpPos.set(region.station[0], top, region.station[1]), tmpQuat.identity(), tmpScale.set(3, PYLON_H - 0.3, 3));
      this.substations?.setMatrixAt(i, tmpMatrix);
      tmpMatrix.compose(tmpPos.set(region.station[0], top + 0.06, region.station[1]), tmpQuat.identity(), tmpScale.set(11, 1, 11));
      this.stationRings?.setMatrixAt(i, tmpMatrix);
    });
    this.substations.raycast = () => undefined;
    this.stationRings.raycast = () => undefined;
    this.stationRings.renderOrder = 1;
    this.addLayer(this.substations, 'country');
    this.addLayer(this.stationRings, 'country', { base: 0.85 });

    const tubes: BufferGeometry[] = [];
    const pylonSites: Vector3[] = [];
    interface Span {
      readonly a: RegionInfo;
      readonly bxz: XZ;
      readonly bGov: number;
      readonly bNode: AreaNode | null;
      readonly bStress: FlowTone;
      readonly kv: number;
    }
    const spans: Span[] = [];
    if (this.overview !== null) {
      for (const link of this.overview.transmission) {
        const a = this.regions.get(link.fromGovernorateId);
        const b = this.regions.get(link.toGovernorateId);
        if (a !== undefined && b !== undefined) spans.push({ a, bxz: b.station, bGov: b.gov, bNode: b.node, bStress: b.stress, kv: link.voltageKv });
      }
      // Cross-border ties (Algeria, Libya): a stub from the governorate's substation towards the frontier.
      for (const tie of this.overview.crossBorder) {
        const a = this.regions.get(tie.governorateId);
        if (a === undefined) continue;
        const rad = (tie.bearingDeg * Math.PI) / 180;
        spans.push({ a, bxz: [a.station[0] + Math.sin(rad) * 52, a.station[1] - Math.cos(rad) * 52], bGov: -1, bNode: null, bStress: 'normal', kv: tie.voltageKv });
      }
    } else {
      const seen = new Set<string>();
      for (const a of regions) {
        const nearest = regions
          .filter((b) => b !== a)
          .map((b) => ({ b, d: Math.hypot(b.station[0] - a.station[0], b.station[1] - a.station[1]) }))
          .sort((p, q) => p.d - q.d)
          .slice(0, 2);
        for (const { b } of nearest) {
          const key = [a.node.id, b.node.id].sort().join('|');
          if (seen.has(key)) continue;
          seen.add(key);
          spans.push({ a, bxz: b.station, bGov: b.gov, bNode: b.node, bStress: b.stress, kv: 150 });
        }
      }
    }
    for (const span of spans) {
      const { a } = span;
      const d = Math.hypot(span.bxz[0] - a.station[0], span.bxz[1] - a.station[1]);
      const count = Math.max(1, Math.round(d / 24));
      const path = new CurvePath<Vector3>();
      let prev = new Vector3(a.station[0], this.topOf(a.gov) + PYLON_H, a.station[1]);
      for (let i = 1; i <= count; i += 1) {
        const t = i / count;
        const x = MathUtils.lerp(a.station[0], span.bxz[0], t);
        const z = MathUtils.lerp(a.station[1], span.bxz[1], t);
        const ground = i === count && span.bGov !== -1 ? this.topOf(span.bGov) : this.groundAtPoint(x, z);
        const next = new Vector3(x, ground + PYLON_H, z);
        const mid = prev.clone().lerp(next, 0.5);
        mid.y -= Math.min(2.6, prev.distanceTo(next) * 0.07);
        path.add(new QuadraticBezierCurve3(prev, mid, next));
        if (i < count || span.bGov === -1) pylonSites.push(new Vector3(x, ground, z));
        prev = next;
      }
      const bState = span.bNode?.state ?? 'normal';
      const tone: FlowTone = ALERT_STATES.has(a.node.state) ? a.node.state : ALERT_STATES.has(bState) ? bState : a.stress === 'stressed' || span.bStress === 'stressed' ? 'stressed' : 'normal';
      tubes.push(tagFlow(new TubeGeometry(path, count * 14, KV_RADIUS[span.kv] ?? 1.9, 6, false), tone, -2, path.getLength()));
    }
    this.flowMesh(tubes, 26, 'country');

    // Lattice-like pylons: tapered 4-sided masts under each span joint.
    this.pylons = new InstancedMesh(new CylinderGeometry(0.5, 2.2, 1, 4).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.55, metalness: 0.4 }), Math.max(1, pylonSites.length));
    this.pylons.count = pylonSites.length;
    pylonSites.forEach((site, i) => {
      tmpMatrix.compose(site, tmpQuat.identity(), tmpScale.set(1, PYLON_H, 1));
      this.pylons?.setMatrixAt(i, tmpMatrix);
    });
    this.pylons.raycast = () => undefined;
    this.addLayer(this.pylons, 'country');

    // Regional incident beacons (on substations).
    const alerting = regions.filter((region) => ALERT_STATES.has(region.node.state));
    this.addBeacons(
      alerting.map((region) => ({ x: region.station[0], y: this.topOf(region.gov) + PYLON_H, z: region.station[1], state: region.node.state })),
      'country',
      7,
    );
  }

  /**
   * Governorate MV network: a primary substation yard per governorate (pad,
   * two transformer tanks, stress ring), MV feeders from it to every delegation
   * distribution transformer, and a translucent zone pad per delegation.
   */
  private buildRegional() {
    const regions = [...this.regions.values()];
    const hoods = this.hoodOrder.map((id) => this.hoods.get(id)).filter((hood): hood is HoodInfo => hood !== undefined);
    const n = Math.max(1, regions.length);
    this.yardPads = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.8, metalness: 0.05 }), n);
    this.yardTanks = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.35, metalness: 0.45, emissiveIntensity: 0.3 }), n * 2);
    this.yardRings = new InstancedMesh(new RingGeometry(0.88, 1, 64).rotateX(-Math.PI / 2), new MeshBasicMaterial({ depthWrite: false }), n);
    this.yardPads.count = regions.length;
    this.yardTanks.count = regions.length * 2;
    this.yardRings.count = regions.length;
    regions.forEach((region, i) => {
      const [x, z] = region.station;
      const top = this.topOf(region.gov);
      const f = this.hwScale(region.gov);
      tmpMatrix.compose(tmpPos.set(x, top, z), tmpQuat.identity(), tmpScale.set(3.2 * f, 0.22 * f, 2.4 * f));
      this.yardPads?.setMatrixAt(i, tmpMatrix);
      for (const side of [0, 1]) {
        tmpMatrix.compose(tmpPos.set(x + (side === 0 ? -0.75 : 0.75) * f, top + 0.22 * f, z), tmpQuat.identity(), tmpScale.set(0.9 * f, 1.35 * f, 1.1 * f));
        this.yardTanks?.setMatrixAt(i * 2 + side, tmpMatrix);
      }
      tmpMatrix.compose(tmpPos.set(x, top + 0.05, z), tmpQuat.identity(), tmpScale.set(3.4 * f, 1, 3.4 * f));
      this.yardRings?.setMatrixAt(i, tmpMatrix);
    });
    for (const mesh of [this.yardPads, this.yardTanks, this.yardRings]) mesh.raycast = () => undefined;
    this.addLayer(this.yardPads, 'region');
    this.addLayer(this.yardTanks, 'region');
    this.addLayer(this.yardRings, 'region', { base: 0.9 });

    // Delegation zone pads (approximate areas around each delegation hub) and their rims.
    this.zonePads = new InstancedMesh(new CylinderGeometry(1, 1, 1, 48).translate(0, 0.5, 0), new MeshBasicMaterial({ depthWrite: false }), Math.max(1, hoods.length));
    this.zoneRings = new InstancedMesh(new RingGeometry(0.94, 1, 72).rotateX(-Math.PI / 2), new MeshBasicMaterial({ depthWrite: false }), Math.max(1, hoods.length));
    this.zonePads.count = hoods.length;
    this.zoneRings.count = hoods.length;
    hoods.forEach((hood, i) => {
      const top = this.topOf(hood.gov);
      tmpMatrix.compose(tmpPos.set(hood.hub[0], top + 0.01, hood.hub[1]), tmpQuat.identity(), tmpScale.set(hood.zone, 0.04, hood.zone));
      this.zonePads?.setMatrixAt(i, tmpMatrix);
      tmpMatrix.compose(tmpPos.set(hood.hub[0], top + 0.06, hood.hub[1]), tmpQuat.identity(), tmpScale.set(hood.zone, 1, hood.zone));
      this.zoneRings?.setMatrixAt(i, tmpMatrix);
    });
    this.zonePads.raycast = () => undefined;
    this.zoneRings.raycast = () => undefined;
    this.zonePads.renderOrder = 1;
    this.zoneRings.renderOrder = 1;
    this.addLayer(this.zonePads, 'region', { base: 0.16 });
    this.addLayer(this.zoneRings, 'region', { base: 0.7 });

    // Distribution transformers at delegation hubs (pickable).
    const disk = new CylinderGeometry(1, 1, 1, 12).translate(0, 0.5, 0);
    this.hoodDisks = new InstancedMesh(disk, new MeshStandardMaterial({ roughness: 0.45, metalness: 0.25, emissiveIntensity: 0.25 }), Math.max(1, hoods.length));
    this.hoodDisks.count = hoods.length;
    hoods.forEach((hood, i) => {
      const f = this.hwScale(hood.gov);
      tmpMatrix.compose(tmpPos.set(hood.hub[0], this.topOf(hood.gov), hood.hub[1]), tmpQuat.identity(), tmpScale.set(0.7 * f, 1.1 * f, 0.7 * f));
      this.hoodDisks?.setMatrixAt(i, tmpMatrix);
    });
    this.hoodDisks.computeBoundingSphere();
    this.addLayer(this.hoodDisks, 'region', { base: 0.95 });

    // MV feeders: yard → each delegation transformer (calm, amber when stressed, blinking red on fault).
    const tubes: BufferGeometry[] = [];
    for (const hood of hoods) {
      const region = this.regionByGov.get(hood.gov);
      if (region === undefined) continue;
      const top = this.topOf(hood.gov);
      const f = this.hwScale(hood.gov);
      const start = new Vector3(region.station[0], top + 1.6 * f, region.station[1]);
      const end = new Vector3(hood.hub[0], top + 1.1 * f, hood.hub[1]);
      const d = start.distanceTo(end);
      const mid = start.clone().lerp(end, 0.5);
      mid.y += (0.6 + d * 0.1) * f;
      const curve = new QuadraticBezierCurve3(start, mid, end);
      tubes.push(tagFlow(new TubeGeometry(curve, 32, 0.32 * f, 6, false), stressOf(hood.node), hood.gov, curve.getLength()));
    }
    this.flowMesh(tubes, 3, 'region');

    this.addBeacons(
      hoods.filter((hood) => ALERT_STATES.has(hood.node.state)).map((hood) => ({ x: hood.hub[0], y: this.topOf(hood.gov) + 1.1 * this.hwScale(hood.gov), z: hood.hub[1], state: hood.node.state })),
      'region',
      0.9,
    );
  }

  /** Street LV network: blocks, houses, roofs, PV, high-load bands, poles, LV feeders, service drops, beacons. */
  private buildStreets() {
    const houses = this.houseOrder.map((id) => this.houses.get(id)).filter((house): house is HouseInfo => house !== undefined);
    const count = Math.max(1, houses.length);
    const body = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const roofShape = new Shape();
    roofShape.moveTo(-0.5, 0);
    roofShape.lineTo(0.5, 0);
    roofShape.lineTo(0, 1);
    roofShape.closePath();
    const roof = new ExtrudeGeometry(roofShape, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).rotateY(Math.PI / 2);

    this.houseBodies = new InstancedMesh(body, new MeshStandardMaterial({ roughness: 0.78, metalness: 0 }), count);
    this.houseRoofs = new InstancedMesh(roof, new MeshStandardMaterial({ roughness: 0.6, metalness: 0.05 }), count);
    this.houseBodies.count = houses.length;
    this.houseRoofs.count = houses.length;
    const prosumers = houses.filter((house) => house.node.isProsumer);
    const heavy = houses.filter((house) => house.node.loadClass === 'high_load');
    this.panels = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ roughness: 0.25, metalness: 0.55 }), Math.max(1, prosumers.length));
    this.panels.count = prosumers.length;
    this.bands = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ roughness: 0.4, metalness: 0.1 }), Math.max(1, heavy.length));
    this.bands.count = heavy.length;

    houses.forEach((house, i) => {
      const base = this.topOf(house.gov);
      tmpQuat.setFromAxisAngle(UP, house.rotY);
      tmpMatrix.compose(tmpPos.set(house.lot[0], base, house.lot[1]), tmpQuat, tmpScale.set(HOUSE_W, house.bodyH, HOUSE_D));
      this.houseBodies?.setMatrixAt(i, tmpMatrix);
      tmpMatrix.compose(tmpPos.set(house.lot[0], base + house.bodyH, house.lot[1]), tmpQuat, tmpScale.set(HOUSE_W * 1.06, ROOF_H, HOUSE_D * 1.1));
      this.houseRoofs?.setMatrixAt(i, tmpMatrix);
    });
    prosumers.forEach((house, i) => {
      const slope = Math.atan2(ROOF_H, HOUSE_D * 0.55);
      tmpQuat.setFromAxisAngle(UP, house.rotY).multiply(tmpQuat2.setFromAxisAngle(X_AXIS, house.facing * slope));
      const local = new Vector3(0, house.bodyH + ROOF_H * 0.5 + 0.0005, house.facing * HOUSE_D * 0.27).applyAxisAngle(UP, house.rotY);
      tmpMatrix.compose(tmpPos.set(house.lot[0] + local.x, this.topOf(house.gov) + local.y, house.lot[1] + local.z), tmpQuat, tmpScale.set(HOUSE_W * 0.74, 0.0007, HOUSE_D * 0.4));
      this.panels?.setMatrixAt(i, tmpMatrix);
    });
    heavy.forEach((house, i) => {
      tmpQuat.setFromAxisAngle(UP, house.rotY);
      tmpMatrix.compose(tmpPos.set(house.lot[0], this.topOf(house.gov) + house.bodyH * 0.78, house.lot[1]), tmpQuat, tmpScale.set(HOUSE_W * 1.07, house.bodyH * 0.16, HOUSE_D * 1.07));
      this.bands?.setMatrixAt(i, tmpMatrix);
    });
    this.houseBodies.computeBoundingSphere();
    this.houseRoofs.computeBoundingSphere();
    this.panels.raycast = () => undefined;
    this.bands.raycast = () => undefined;
    for (const mesh of [this.houseBodies, this.houseRoofs, this.panels, this.bands]) this.addLayer(mesh, 'neighborhood');

    // Street strips: one per block, centred on its lots, along the block bearing.
    const blocks = new Map<string, HouseInfo[]>();
    for (const house of houses) {
      const id = house.node.block?.blockId ?? house.node.id;
      blocks.set(id, [...(blocks.get(id) ?? []), house]);
    }
    this.streets = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ roughness: 1, metalness: 0 }), Math.max(1, blocks.size));
    this.streets.count = blocks.size;
    let b = 0;
    const laneMats: Matrix4[] = [];
    for (const [blockId, members] of blocks) {
      const first = members[0];
      if (first === undefined) continue;
      const cx = members.reduce((sum, house) => sum + house.lot[0], 0) / members.length;
      const cz = members.reduce((sum, house) => sum + house.lot[1], 0) / members.length;
      const slots = Math.max(...members.map((house) => house.node.block?.slot ?? 0)) + 1;
      const length = slots * 0.034 + 0.05;
      const y = this.topOf(first.gov);
      tmpQuat.setFromAxisAngle(UP, first.rotY);
      tmpMatrix.compose(tmpPos.set(cx, y + 0.0003, cz), tmpQuat, tmpScale.set(length, 0.0006, STREET_W));
      this.streets.setMatrixAt(b, tmpMatrix);
      laneMats.push(tmpMatrix.clone().compose(tmpPos.set(cx, y + 0.0007, cz), tmpQuat, tmpScale.set(length * 0.92, 0.0003, 0.0006)));
      const along = new Vector3(1, 0, 0).applyAxisAngle(UP, first.rotY);
      this.streetRuns.set(blockId, { x: cx - (along.x * length) / 2, z: cz - (along.z * length) / 2, ax: along.x, az: along.z, y, length });
      b += 1;
    }
    this.streets.raycast = () => undefined;
    this.addLayer(this.streets, 'neighborhood');

    // Distribution transformers at delegation hubs (pole-top tanks).
    const hoods = this.hoodOrder.map((id) => this.hoods.get(id)).filter((hood): hood is HoodInfo => hood !== undefined);
    this.transformers = new InstancedMesh(new CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.4, metalness: 0.3, emissiveIntensity: 0.4 }), Math.max(1, hoods.length));
    this.transformers.count = hoods.length;
    hoods.forEach((hood, i) => {
      tmpMatrix.compose(tmpPos.set(hood.hub[0], this.topOf(hood.gov), hood.hub[1]), tmpQuat.identity(), tmpScale.set(0.009, 0.022, 0.009));
      this.transformers?.setMatrixAt(i, tmpMatrix);
    });
    this.transformers.computeBoundingSphere();
    this.addLayer(this.transformers, 'neighborhood');

    // LV street feeders: transformer → street start → along the block, on poles.
    const feeders: BufferGeometry[] = [];
    const poleSites: Vector3[] = [];
    const poleRots: number[] = [];
    for (const [blockId, members] of blocks) {
      const run = this.streetRuns.get(blockId);
      const first = members[0];
      const hood = first?.node.parentId === null || first === undefined ? undefined : this.hoods.get(first.node.parentId);
      if (run === undefined || hood === undefined) continue;
      const worst = members.reduce<NodeState>((acc, house) => (ALERT_STATES.has(house.node.state) && NODE_STATES.indexOf(house.node.state) > NODE_STATES.indexOf(acc) ? house.node.state : acc), 'normal');
      const h = run.y + POLE_H;
      const end = new Vector3(run.x + run.ax * run.length, h, run.z + run.az * run.length);
      const points = [new Vector3(hood.hub[0], run.y + 0.02, hood.hub[1]), new Vector3(run.x, h, run.z), end];
      const curve = new CurvePath<Vector3>();
      for (let i = 1; i < points.length; i += 1) {
        const p0 = points[i - 1];
        const p1 = points[i];
        if (p0 === undefined || p1 === undefined) continue;
        const mid = p0.clone().lerp(p1, 0.5);
        mid.y -= Math.min(0.0025, p0.distanceTo(p1) * 0.03);
        curve.add(new QuadraticBezierCurve3(p0, mid, p1));
      }
      feeders.push(tagFlow(new TubeGeometry(curve, 40, 0.0007, 4, false), worst, first?.gov ?? -1, curve.getLength()));
      for (let d = 0; d <= run.length + 1e-6; d += 0.068) {
        poleSites.push(new Vector3(run.x + run.ax * d, run.y, run.z + run.az * d));
        poleRots.push(Math.atan2(-run.ax, -run.az));
      }
    }
    this.flowMesh(feeders, 0.04, 'neighborhood');
    this.poles = new InstancedMesh(new CylinderGeometry(0.0005, 0.0008, 1, 5).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.7, metalness: 0.2 }), Math.max(1, poleSites.length));
    this.poles.count = poleSites.length;
    poleSites.forEach((site, i) => {
      tmpMatrix.compose(site, tmpQuat.identity(), tmpScale.set(1, POLE_H, 1));
      this.poles?.setMatrixAt(i, tmpMatrix);
    });
    this.poles.raycast = () => undefined;
    this.addLayer(this.poles, 'neighborhood');

    // Service drops: LV line → house eave. Prosumers export, so their pulses run house → street (emerald).
    const drops: BufferGeometry[] = [];
    for (const house of houses) {
      const run = this.streetRuns.get(house.node.block?.blockId ?? house.node.id);
      if (run === undefined) continue;
      const along = MathUtils.clamp((house.lot[0] - run.x) * run.ax + (house.lot[1] - run.z) * run.az, 0, run.length);
      const tap = new Vector3(run.x + run.ax * along, run.y + POLE_H, run.z + run.az * along);
      const eave = new Vector3(house.lot[0], run.y + house.bodyH * 0.9, house.lot[1]);
      const sag = tap.clone().lerp(eave, 0.5);
      sag.y -= 0.0012;
      const exporting = house.node.isProsumer && !ALERT_STATES.has(house.node.state);
      const path = exporting ? [eave, sag, tap] : [tap, sag, eave];
      const { geometry, length } = polylineGeometry(path);
      const tone: FlowTone = ALERT_STATES.has(house.node.state) ? house.node.state : exporting ? 'prosumer_exporting' : 'normal';
      drops.push(tagFlow(geometry, tone, house.gov, length));
    }
    this.flowMesh(drops, 0.012, 'neighborhood', true);

    // District dressing: every delegation reads as one electrical district, not floating houses.
    this.districtDress = [];
    const dressLayer = (mesh: InstancedMesh, base: number, order: number) => {
      // Flush on the plateau: depth bias instead of z-fighting at street-level zoom.
      const material = mesh.material as Material;
      material.polygonOffset = true;
      material.polygonOffsetFactor = -2;
      material.polygonOffsetUnits = -2;
      mesh.raycast = () => undefined;
      mesh.renderOrder = order;
      this.districtDress.push(mesh);
      this.addLayer(mesh, 'neighborhood', { base });
    };
    const nHoods = Math.max(1, hoods.length);
    this.districtPads = new InstancedMesh(new CylinderGeometry(1, 1, 1, 56).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 1, metalness: 0 }), nHoods);
    this.districtRims = new InstancedMesh(new RingGeometry(0.975, 1, 72).rotateX(-Math.PI / 2), new MeshBasicMaterial({ depthWrite: false }), nHoods);
    this.districtPads.count = hoods.length;
    this.districtRims.count = hoods.length;
    this.compounds = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.9, metalness: 0 }), nHoods);
    this.cabinets = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.5, metalness: 0.3 }), nHoods * 2);
    this.compounds.count = hoods.length;
    this.cabinets.count = hoods.length * 2;
    hoods.forEach((hood, i) => {
      const top = this.topOf(hood.gov);
      const parent = GOVERNORATES[hood.gov];
      // Never wider than the lots need, never past the parent governorate's border.
      const inset = parent === undefined ? Infinity : boundaryDistance(parent, hood.hub[0], hood.hub[1]) * 0.92;
      const r = Math.max(hood.radius + 0.02, Math.min(hood.radius + 0.05, inset));
      tmpMatrix.compose(tmpPos.set(hood.hub[0], top + 0.0001, hood.hub[1]), tmpQuat.identity(), tmpScale.set(r, 0.0002, r));
      this.districtPads?.setMatrixAt(i, tmpMatrix);
      tmpMatrix.compose(tmpPos.set(hood.hub[0], top + 0.0006, hood.hub[1]), tmpQuat.identity(), tmpScale.set(r, 1, r));
      this.districtRims?.setMatrixAt(i, tmpMatrix);
      tmpMatrix.compose(tmpPos.set(hood.hub[0], top + 0.0002, hood.hub[1]), tmpQuat.identity(), tmpScale.set(0.034, 0.0006, 0.026));
      this.compounds?.setMatrixAt(i, tmpMatrix);
      [-1, 1].forEach((side, k) => {
        tmpMatrix.compose(tmpPos.set(hood.hub[0] + side * 0.011, top + 0.0008, hood.hub[1] + 0.006), tmpQuat.identity(), tmpScale.set(0.006, 0.0075, 0.0045));
        this.cabinets?.setMatrixAt(i * 2 + k, tmpMatrix);
      });
    });
    dressLayer(this.districtPads, 0.55, 0);
    dressLayer(this.districtRims, 0.95, 1);
    dressLayer(this.compounds, 1, 1);
    dressLayer(this.cabinets, 1, 1);

    this.plotPads = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 1, metalness: 0 }), count);
    this.plotPads.count = houses.length;
    houses.forEach((house, i) => {
      tmpQuat.setFromAxisAngle(UP, house.rotY);
      tmpMatrix.compose(tmpPos.set(house.lot[0], this.topOf(house.gov) + 0.0002, house.lot[1]), tmpQuat, tmpScale.set(HOUSE_W * 1.45, 0.0003, HOUSE_D * 1.7));
      this.plotPads?.setMatrixAt(i, tmpMatrix);
    });
    dressLayer(this.plotPads, 0.9, 1);

    this.crossarms = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ roughness: 0.7, metalness: 0.2 }), Math.max(1, poleSites.length));
    this.crossarms.count = poleSites.length;
    poleSites.forEach((site, i) => {
      tmpQuat.setFromAxisAngle(UP, poleRots[i] ?? 0);
      tmpMatrix.compose(tmpPos.set(site.x, site.y + POLE_H, site.z), tmpQuat, tmpScale.set(0.0042, 0.0003, 0.0003));
      this.crossarms?.setMatrixAt(i, tmpMatrix);
    });
    dressLayer(this.crossarms, 1, 2);

    this.laneLines = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ roughness: 0.9, metalness: 0 }), Math.max(1, laneMats.length));
    this.laneLines.count = laneMats.length;
    laneMats.forEach((matrix, i) => this.laneLines?.setMatrixAt(i, matrix));
    dressLayer(this.laneLines, 0.8, 2);

    this.addBeacons(
      houses
        .filter((house) => ALERT_STATES.has(house.node.state) || house.node.activeIncidentId !== null)
        .map((house) => ({ x: house.lot[0], y: this.topOf(house.gov) + house.bodyH + ROOF_H, z: house.lot[1], state: house.node.state })),
      'neighborhood',
      0.006,
    );
  }

  private addBeacons(points: readonly { x: number; y: number; z: number; state: NodeState }[], level: MapLevel, size: number) {
    if (points.length === 0) return;
    const pins = new InstancedMesh(new OctahedronGeometry(1, 0), new MeshStandardMaterial({ roughness: 0.3, metalness: 0.1, emissiveIntensity: 0.6 }), points.length);
    const ringMaterial = new MeshBasicMaterial({ transparent: true, depthWrite: false });
    const rings = new InstancedMesh(new RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2), ringMaterial, points.length);
    const pinBase: Matrix4[] = [];
    const ringBase: Matrix4[] = [];
    points.forEach((point, i) => {
      pinBase.push(new Matrix4().makeTranslation(point.x, point.y + size * 2.2, point.z));
      ringBase.push(new Matrix4().makeTranslation(point.x, point.y + size * 0.05, point.z));
      const color = tmpColor.set(this.palette.state[point.state]);
      pins.setColorAt(i, color);
      rings.setColorAt(i, color);
    });
    pins.instanceMatrix.setUsage(DynamicDrawUsage);
    rings.instanceMatrix.setUsage(DynamicDrawUsage);
    pins.raycast = () => undefined;
    rings.raycast = () => undefined;
    pins.userData = { states: points.map((point) => point.state) };
    rings.userData = { states: points.map((point) => point.state) };
    rings.renderOrder = 3;
    this.beaconPins.push({ mesh: pins, base: pinBase, level, size });
    this.beaconRings.push({ mesh: rings, base: ringBase, level, size, material: ringMaterial });
    this.addLayer(pins, level);
    this.addLayer(rings, level, { managed: false });
    this.animateBeacons(0);
  }

  /* ------------------------------------------------------------- Colours */
  private passesFilter(state: NodeState): boolean {
    return this.stateFilter === null || this.stateFilter.has(state);
  }

  private paintInstances() {
    const palette = this.palette;
    const dim = new Color(palette.dim);
    const house = new Color(palette.house);
    const paint = (mesh: InstancedMesh | null, states: readonly NodeState[], colorOf: (state: NodeState) => Color) => {
      if (mesh === null) return;
      states.forEach((state, i) => {
        const color = colorOf(state).clone();
        if (!this.passesFilter(state)) color.lerp(dim, 0.82);
        mesh.setColorAt(i, color);
      });
      if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
    };
    const stateColor = (state: NodeState) => new Color(palette.state[state]);
    const toneColor = (tone: FlowTone) => new Color(tone === 'stressed' ? palette.highLoad : tone === 'normal' ? palette.glow : palette.state[tone]);
    const regions = [...this.regions.values()];
    const regionStates = regions.map((region) => region.node.state);
    paint(this.substations, regionStates, () => new Color(palette.glow));
    if (this.substations !== null) (this.substations.material as MeshStandardMaterial).emissive.set(palette.glow);
    if (this.stationRings !== null) {
      this.stationRingTones.forEach((tone, i) => this.stationRings?.setColorAt(i, toneColor(tone)));
      if (this.stationRings.instanceColor !== null) this.stationRings.instanceColor.needsUpdate = true;
    }
    if (this.pylons !== null) (this.pylons.material as MeshStandardMaterial).color.set(palette.dimEdge);
    if (this.poles !== null) (this.poles.material as MeshStandardMaterial).color.set(palette.dimEdge);
    if (this.yardPads !== null) (this.yardPads.material as MeshStandardMaterial).color.set(palette.street);
    if (this.yardTanks !== null) {
      const material = this.yardTanks.material as MeshStandardMaterial;
      material.color.set(palette.house);
      material.emissive.set(palette.glow);
    }
    // Yard rings and delegation zones: tinted by stress / state, receded outside the focused governorate.
    const dimmed = (gov: number, color: Color) => (this.focusGov !== -1 && gov !== this.focusGov ? color.lerp(dim, 0.75) : color);
    if (this.yardRings !== null) {
      regions.forEach((region, i) => this.yardRings?.setColorAt(i, dimmed(region.gov, toneColor(region.stress))));
      if (this.yardRings.instanceColor !== null) this.yardRings.instanceColor.needsUpdate = true;
    }
    const hoodInfos = this.hoodOrder.map((id) => this.hoods.get(id)).filter((hood): hood is HoodInfo => hood !== undefined);
    for (const mesh of [this.zonePads, this.zoneRings]) {
      if (mesh === null) continue;
      hoodInfos.forEach((hood, i) => {
        const color = dimmed(hood.gov, toneColor(stressOf(hood.node)));
        if (!this.passesFilter(hood.node.state)) color.lerp(dim, 0.82);
        mesh.setColorAt(i, color);
      });
      if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
    }
    const hoodStates = this.hoodOrder.map((id) => this.hoods.get(id)?.node.state ?? 'normal');
    paint(this.hoodDisks, hoodStates, (state) => (state === 'normal' ? new Color(palette.glow) : stateColor(state)));
    if (this.hoodDisks !== null) (this.hoodDisks.material as MeshStandardMaterial).emissive.set(palette.glow);
    paint(this.transformers, hoodStates, () => new Color(palette.glow));
    if (this.transformers !== null) (this.transformers.material as MeshStandardMaterial).emissive.set(palette.glow);
    const houseStates = this.houseOrder.map((id) => this.houses.get(id)?.node.state ?? 'normal');
    paint(this.houseBodies, houseStates, (state) => (state === 'normal' || state === 'prosumer_exporting' ? house.clone() : house.clone().lerp(stateColor(state), 0.35)));
    paint(this.houseRoofs, houseStates, stateColor);
    const prosumerStates = this.houseOrder.flatMap((id) => {
      const info = this.houses.get(id);
      return info !== undefined && info.node.isProsumer ? [info.node.state] : [];
    });
    paint(this.panels, prosumerStates, () => new Color(palette.solar));
    const heavyStates = this.houseOrder.flatMap((id) => {
      const info = this.houses.get(id);
      return info !== undefined && info.node.loadClass === 'high_load' ? [info.node.state] : [];
    });
    paint(this.bands, heavyStates, () => new Color(palette.highLoad));
    if (this.streets !== null) {
      for (let i = 0; i < this.streets.count; i += 1) this.streets.setColorAt(i, tmpColor.set(palette.street));
      if (this.streets.instanceColor !== null) this.streets.instanceColor.needsUpdate = true;
    }
    const solid = (mesh: InstancedMesh | null, color: string) => {
      if (mesh === null) return;
      for (let i = 0; i < mesh.count; i += 1) mesh.setColorAt(i, tmpColor.set(color));
      if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
    };
    solid(this.districtPads, palette.street);
    solid(this.districtRims, palette.glow);
    solid(this.compounds, palette.dimEdge);
    solid(this.cabinets, palette.glow);
    solid(this.plotPads, palette.land);
    solid(this.crossarms, palette.dimEdge);
    solid(this.laneLines, palette.house);
    for (const group of [...this.beaconPins, ...this.beaconRings]) {
      const states = (group.mesh.userData as { states?: NodeState[] }).states ?? [];
      paint(group.mesh, states, stateColor);
    }
    for (const group of this.beaconPins) (group.mesh.material as MeshStandardMaterial).emissive.set(palette.glow).multiplyScalar(0.15);
  }

  private dispatchIndex(gov: number): number {
    const id = this.govDispatch[gov];
    return id === null || id === undefined ? 0 : [...this.dispatchGovs.keys()].indexOf(id);
  }

  /** Goal colours for each governorate (lerped every frame). */
  private updateGovGoals(snap = false) {
    const palette = this.palette;
    const land = new Color(palette.land);
    const edge = new Color(palette.landEdge);
    const dim = new Color(palette.dim);
    const dimEdge = new Color(palette.dimEdge);
    const glow = new Color(palette.glow);
    const tierSet = this.legacy ? null : this.tierGovSet();
    this.govMeshes.forEach((mesh, i) => {
      const region = this.regionByGov.get(i);
      const goal = this.govColor[i];
      if (goal === undefined) return;
      const state = region?.node.state;
      const top = land.clone();
      const side = edge.clone();
      if (state !== undefined) {
        const tint = new Color(palette.state[state]);
        // At street level the plateau is ground: keep only a whisper of the status tint.
        const street = this.legacy ? this.level === 'neighborhood' : this.tier.level >= 4;
        top.lerp(tint, street ? 0 : state === 'normal' ? 0.14 : 0.42);
        side.lerp(tint, street ? 0.1 : state === 'normal' ? 0.2 : 0.45);
      }
      const filteredOut = region !== undefined && this.stateFilter !== null && !NODE_STATES.some((s) => this.stateFilter?.has(s) === true && region.node.stateCounts[s] > 0);
      const receded = (this.legacy ? this.level !== 'country' && this.focusGov !== -1 && this.focusGov !== i : tierSet !== null && !tierSet.has(i)) || filteredOut || region === undefined;
      // National: neighbouring dispatch zones alternate a faint tone so the 7 zones read as groups.
      if (!this.legacy && this.tier.level === 1 && this.dispatchIndex(i) % 2 === 1) top.lerp(dim, 0.12);
      if (receded) {
        top.lerp(dim, 0.78);
        side.lerp(dimEdge, 0.78);
      }
      if (this.hoverSet.has(i) || i === this.hoverGov) {
        top.lerp(glow, 0.12);
        side.lerp(glow, 0.12);
      }
      goal.top.copy(top);
      goal.side.copy(side);
      goal.edge.copy(i === this.focusGov && this.level !== 'country' ? glow : receded ? dimEdge : edge);
      if (snap) {
        mesh.material[0]?.color.copy(top);
        mesh.material[1]?.color.copy(side);
      }
    });
  }

  /* ------------------------------------------------------------- Public API */
  setFocus(nodeId: NodeId) {
    this.focusId = nodeId;
    this.focusGov = this.govOf(nodeId);
    for (const material of this.flowMaterials) {
      const uniform = material.uniforms.uFocus;
      if (uniform !== undefined) uniform.value = this.focusGov;
    }
    this.paintInstances();
    this.updateGovGoals();
  }

  setSelectedHouse(nodeId: NodeId | null) {
    this.selectedHouse = nodeId;
    this.updateSelection();
  }

  setStateFilter(filter: ReadonlySet<NodeState> | null) {
    this.stateFilter = filter;
    this.paintInstances();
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

  /** Re-reads `[data-node]` label elements rendered by React and measures them once. */
  refreshLabels() {
    const layer = this.labelLayer;
    if (layer === null) {
      this.labels = [];
      this.tierLabels = [];
      this.leaderSvg?.remove();
      this.leaderSvg = null;
      return;
    }
    const previous = this.labels.length + this.tierLabels.length;
    this.labels = Array.from(layer.querySelectorAll<HTMLElement>('[data-node]')).flatMap((el): LabelEntry[] => {
      const nodeId = el.dataset.node ?? '';
      const show = el.dataset.show as MapLevel | undefined;
      const a = el.dataset.anchor;
      const anchor = a === 'station' || a === 'hub' || a === 'house' ? a : 'area';
      const parent = el.dataset.parent ?? null;
      return show === undefined ? [] : [{ el, nodeId, show, anchor, parent, gov: this.govOf(nodeId), w: 0, h: 0, transform: '', opacity: -1, shown: el.style.visibility === 'visible' }];
    });
    this.tierLabels = Array.from(layer.querySelectorAll<HTMLElement>('[data-tier]')).flatMap((el): TierLabelEntry[] => {
      const kind = el.dataset.tier;
      const id = el.dataset.id;
      if (id === undefined || (kind !== 'dispatch' && kind !== 'governorate' && kind !== 'delegation' && kind !== 'sector' && kind !== 'poste' && kind !== 'building')) return [];
      return [{ el, kind, id, w: 0, h: 0, transform: '', opacity: -1, shown: el.style.visibility === 'visible' }];
    });
    if (this.leaderSvg === null || this.labels.length + this.tierLabels.length !== previous) this.buildLeaders(this.labels.length + this.tierLabels.length + 4);
    this.hudObserver ??= new ResizeObserver(() => this.measureHud());
    this.hudObserver.disconnect();
    layer.parentElement?.querySelectorAll('.map-hud').forEach((el) => this.hudObserver?.observe(el));
    this.measureLabels();
  }

  /** Label sizes and HUD rectangles are read here (render / resize), never inside the frame loop. */
  private measureLabels() {
    for (const label of this.labels) {
      label.w = label.el.offsetWidth;
      label.h = label.el.offsetHeight;
    }
    for (const label of this.tierLabels) {
      label.w = label.el.offsetWidth;
      label.h = label.el.offsetHeight;
    }
    this.measureHud();
  }

  /** Pulses the feeder circuit of a house (transformer → LV street line → service drop) for a few seconds. */
  pulseCircuit(houseId: NodeId) {
    this.clearPulse();
    const house = this.houses.get(houseId);
    const hood = house?.node.parentId === null || house === undefined ? undefined : this.hoods.get(house.node.parentId);
    const run = house === undefined ? undefined : this.streetRuns.get(house.node.block?.blockId ?? house.node.id);
    if (house === undefined || hood === undefined || run === undefined) return;
    const along = MathUtils.clamp((house.lot[0] - run.x) * run.ax + (house.lot[1] - run.z) * run.az, 0, run.length);
    const h = run.y + POLE_H + 0.0004;
    const points = [
      new Vector3(hood.hub[0], run.y + 0.02, hood.hub[1]),
      new Vector3(run.x, h, run.z),
      new Vector3(run.x + run.ax * along, h, run.z + run.az * along),
      new Vector3(house.lot[0], run.y + house.bodyH * 0.9, house.lot[1]),
    ];
    const curve = new CatmullRomCurve3(points, false, 'centripetal', 0.1);
    const geometry = tagFlow(new TubeGeometry(curve, 64, 0.0022, 6, false), ALERT_STATES.has(house.node.state) ? house.node.state : 'confirmed_fault', -1, curve.getLength());
    const material = flowMaterial(0.03);
    this.paintFlow(material);
    material.transparent = true;
    const mesh = new Mesh(geometry, material);
    mesh.raycast = () => undefined;
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    this.pulse = { mesh, until: performance.now() + (this.reducedMotion ? PULSE_MS / 2 : PULSE_MS) };
  }

  private clearPulse() {
    if (this.pulse === null) return;
    this.scene.remove(this.pulse.mesh);
    this.pulse.mesh.geometry.dispose();
    this.pulse.mesh.material.dispose();
    this.pulse = null;
  }

  getLevel(): MapLevel {
    return this.level;
  }

  zoomBy(factor: number) {
    this.flight = null;
    this.logD.goal += Math.log(factor);
    this.clampTier();
    this.clampGoals();
    this.markInput();
  }

  setFlat(flat: boolean) {
    this.flat = flat;
    this.polar.goal = flat ? 0.04 : LEVEL_POLAR[this.level];
    if (flat) this.az.goal = Math.round(this.az.goal / (Math.PI * 2)) * Math.PI * 2;
  }

  /** Glides the camera to frame a node. `report` is the area that becomes the camera's focus. */
  flyTo(nodeId: NodeId) {
    const pose = this.poseFor(nodeId);
    if (pose === null) return;
    this.lastReport = this.areaOf(nodeId);
    this.userMoved = false;
    this.flyToPose(pose, this.lastReport);
  }

  private flyToPose(pose: CameraPose, report: NodeId | null) {
    const from: CameraPose = { x: this.tx.x, z: this.tz.x, logD: this.logD.x, az: this.az.x, polar: this.polar.x };
    // Keep the current heading; take the shortest turn back to it when far off.
    const to: CameraPose = { ...pose, az: from.az + Math.atan2(Math.sin(pose.az - from.az), Math.cos(pose.az - from.az)) };
    if (this.reducedMotion) {
      this.flight = null;
      this.applyPose(to);
      return;
    }
    const lateral = Math.hypot(to.x - from.x, to.z - from.z);
    const span = Math.max(from.logD, to.logD);
    const bump = Math.max(0, Math.log((lateral * 1.6) / Math.exp(span) + 1e-6));
    const dive = Math.abs(to.logD - from.logD) > 0.35 && bump < 0.01;
    const local = span <= Math.log(LEVEL_REGION_BELOW_KM * 1.1);
    const duration = !this.legacy ? MathUtils.clamp(0.95 + 0.14 * Math.abs(to.logD - from.logD) + 0.2 * bump, 0.95, 2.1) * 1000 : dive && local ? DIVE_MS : MathUtils.clamp(0.85 + 0.12 * Math.abs(to.logD - from.logD) + 0.25 * bump, 0.85, 2.2) * 1000;
    this.flight = { from, to, bump, dive, start: performance.now(), duration, report };
  }

  /* ------------------------------------------------------------- Five-level ladder */
  /** National overview: dispatch zones, HTB backbone classes (400/225/150/90 kV) and cross-border ties. */
  setOverview(overview: NationalOverview) {
    this.overview = overview;
    if (this.snapshot !== null) this.setData(this.snapshot);
  }

  private rebuildDispatch() {
    this.dispatchGovs.clear();
    this.dispatchAnchors.clear();
    this.govDispatch = GOVERNORATES.map(() => null);
    if (this.overview === null) return;
    for (const zone of this.overview.dispatchRegions) {
      const govs = zone.governorateIds.map((id) => this.regions.get(id)?.gov).filter((g): g is number => g !== undefined);
      this.dispatchGovs.set(zone.id, govs);
      for (const g of govs) this.govDispatch[g] = zone.id;
      const members = govs.flatMap((g) => {
        const shape = GOVERNORATES[g];
        return shape === undefined ? [] : [shape];
      });
      if (members.length === 0) continue;
      const [x, z] = groupLabelPoint(members);
      const at = governorateAt(x, z);
      this.dispatchAnchors.set(zone.id, { x, z, gov: at === undefined ? (govs[0] ?? 0) : GOVERNORATES.indexOf(at) });
    }
  }

  /** The legacy street view (an incident home opened in the drawer) owns the camera while on. */
  setLegacy(on: boolean) {
    if (this.legacy === on) return;
    this.legacy = on;
    this.tierHover = null;
    this.hoverSet = new Set();
    this.tierLayer.setLevel(on ? 1 : this.tier.level);
    this.updateGovGoals();
  }

  setTier(state: TierState) {
    this.tier = state;
    this.tierHover = null;
    this.hoverSet = new Set();
    this.tierLayer.setLevel(state.level);
    this.tierLayer.setHover(null);
    this.updateGovGoals();
    if (!this.legacy) this.tierPending = !this.flyToTier();
  }

  setGovernorateDetail(detail: GovernorateDetail | null) {
    const id = detail?.governorate.governorateId ?? '';
    if (id === this.loaded.gov) return;
    const region = detail === null ? undefined : this.regions.get(detail.governorate.governorateId);
    if (detail !== null && region === undefined) return;
    this.loaded = { gov: id, del: '', sec: '' };
    this.tierLayer.setGovernorate(detail, region?.gov ?? -1, region?.station ?? null);
    this.retryTier();
  }

  setDelegationDetail(detail: DelegationDetail | null) {
    const id = detail?.delegation.id ?? '';
    if (id === this.loaded.del) return;
    if (detail !== null && this.tierLayer.cellOf('delegation', id) === null) return;
    this.loaded.del = id;
    this.loaded.sec = '';
    this.tierLayer.setDelegation(detail);
    this.retryTier();
  }

  setSectorView(view: SectorStreetView | null) {
    const id = view?.sector.id ?? '';
    if (id === this.loaded.sec) return;
    if (view !== null && this.tierLayer.cellOf('sector', id) === null) return;
    this.loaded.sec = id;
    this.tierLayer.setSector(view);
    // Street patch extent is only known now: re-frame it (a smooth refit when already flown in).
    if (view !== null && this.tier.level === 5 && !this.legacy) this.tierPending = !this.flyToTier();
    else this.retryTier();
  }

  setSelectedBuilding(id: NodeId | null) {
    this.tierLayer.setSelected(id);
  }

  private retryTier() {
    if (this.tierPending && !this.legacy) this.tierPending = !this.flyToTier();
  }

  private govIndexOfRegion(id: NodeId | null): number {
    return id === null ? -1 : (this.regions.get(id)?.gov ?? -1);
  }

  /** Governorates in play at the current ladder level (others recede); `null` = all (national). */
  private tierGovSet(): ReadonlySet<number> | null {
    if (this.tier.level === 1) return null;
    if (this.tier.level === 2) return new Set(this.tier.dispatchId === null ? [] : (this.dispatchGovs.get(this.tier.dispatchId) ?? []));
    return new Set([this.govIndexOfRegion(this.tier.governorateId)]);
  }

  /** Free-width shift so the framed target sits clear of side HUD panels. */
  private hudShift(d: number): number {
    let freeRight = this.width;
    let freeLeft = 0;
    for (const rect of this.hudRects) {
      if (rect.t > this.height * 0.55 || rect.b < this.height * 0.45) continue;
      if (rect.l > this.width * 0.5) freeRight = Math.min(freeRight, rect.l);
      else if (rect.r < this.width * 0.5) freeLeft = Math.max(freeLeft, rect.r);
    }
    const ndc = ((freeLeft + freeRight) / 2 - this.width / 2) / (this.width / 2);
    return -ndc * d * Math.tan(MathUtils.degToRad(FOV / 2)) * this.camera.aspect;
  }

  private tierPose(state: TierState): CameraPose | null {
    const polar = this.flat ? 0.04 : TIER_POLAR[state.level];
    if (state.level === 1) return { x: COUNTRY_BOUNDS.centerX, z: COUNTRY_BOUNDS.centerZ, logD: Math.log(this.countryDistance()), az: 0, polar };
    if (state.level === 2) {
      const govs = state.dispatchId === null ? [] : (this.dispatchGovs.get(state.dispatchId) ?? []);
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
      if (!Number.isFinite(minX)) return null;
      const d = MathUtils.clamp(this.fitDistance((Math.hypot(maxX - minX, maxZ - minZ) / 2) * 1.5), 60, 460);
      return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 + d * 0.06, logD: Math.log(d), az: 0, polar };
    }
    const shape = GOVERNORATES[this.govIndexOfRegion(state.governorateId)];
    if (state.level === 3) {
      if (shape === undefined) return null;
      const d = MathUtils.clamp(this.fitDistance(shape.radiusKm * 1.0), 14, 380);
      return { x: shape.label[0], z: shape.label[1] + d * 0.08, logD: Math.log(d), az: 0, polar };
    }
    if (state.level === 4) {
      const cell = state.delegationId === null ? null : this.tierLayer.cellOf('delegation', state.delegationId);
      if (cell === null) return null;
      const d = MathUtils.clamp(this.fitDistance(cell.radius * 1.35), 1.5, 220);
      return { x: cell.center[0] + this.hudShift(d), z: cell.center[1] + d * 0.05, logD: Math.log(d), az: 0, polar };
    }
    const cell = state.sectorId === null ? null : this.tierLayer.cellOf('sector', state.sectorId);
    if (cell === null) return null;
    const patch = this.tierLayer.loadedSector() === state.sectorId ? this.tierLayer.patch() : null;
    const d = MathUtils.clamp(this.fitDistance(patch?.radius ?? 0.12), 0.22, 0.9);
    return { x: cell.center[0] + this.hudShift(d), z: cell.center[1] + d * 0.03, logD: Math.log(d), az: 0, polar };
  }

  private flyToTier(): boolean {
    const pose = this.tierPose(this.tier);
    if (pose === null) return false;
    const [lo, hi] = TIER_BAND[this.tier.level];
    this.tierBand = [pose.logD + Math.log(lo), pose.logD + Math.log(hi)];
    this.flyToPose(pose, null);
    return true;
  }

  private tierFlowTube(points: readonly Vector3[], radius: number, tone: TierFlowTone) {
    const [p0, p1, p2] = points;
    if (p0 === undefined || p1 === undefined || p2 === undefined) return null;
    const curve = new QuadraticBezierCurve3(p0, p1, p2);
    const geometry = tagFlow(new TubeGeometry(curve, 28, radius, 5, false), tone, -1, curve.getLength());
    const material = flowMaterial(Math.max(0.04, curve.getLength() * 0.1));
    this.paintFlow(material);
    material.transparent = true;
    if (this.tierFlowMaterials.length > 40) this.tierFlowMaterials.splice(0, 20);
    this.tierFlowMaterials.push(material);
    const object = new Mesh(geometry, material);
    object.raycast = () => undefined;
    object.renderOrder = 3;
    return { object, material };
  }

  /* ------------------------------------------------------------- Helpers */
  private countryDistance(): number {
    const halfW = (COUNTRY_BOUNDS.maxX - COUNTRY_BOUNDS.minX) / 2;
    const halfH = (COUNTRY_BOUNDS.maxZ - COUNTRY_BOUNDS.minZ) / 2;
    return this.fitDistance(Math.max(halfH * 0.92, halfW / Math.max(0.3, this.camera.aspect))) * 1.2;
  }

  private fitDistance(radius: number): number {
    const tan = Math.tan(MathUtils.degToRad(FOV / 2));
    return radius / tan / Math.min(1, Math.max(0.45, this.camera.aspect));
  }

  private govOf(nodeId: NodeId): number {
    const region = this.regions.get(nodeId);
    if (region !== undefined) return region.gov;
    const hood = this.hoods.get(nodeId);
    if (hood !== undefined) return hood.gov;
    const house = this.houses.get(nodeId);
    return house?.gov ?? -1;
  }

  private areaOf(nodeId: NodeId): NodeId {
    const house = this.houses.get(nodeId);
    return house?.node.parentId ?? nodeId;
  }

  private poseFor(nodeId: NodeId): CameraPose | null {
    const snapshot = this.snapshot;
    if (snapshot === null) return null;
    const flatPolar = (level: MapLevel) => (this.flat ? 0.04 : LEVEL_POLAR[level]);
    if (nodeId === snapshot.rootId) {
      return { x: COUNTRY_BOUNDS.centerX, z: COUNTRY_BOUNDS.centerZ, logD: Math.log(this.countryDistance()), az: 0, polar: flatPolar('country') };
    }
    const region = this.regions.get(nodeId);
    if (region !== undefined) {
      const d = MathUtils.clamp(this.fitDistance(region.radius * 0.95), 45, 480);
      return { x: region.center[0], z: region.center[1] + d * 0.08, logD: Math.log(d), az: 0, polar: flatPolar('region') };
    }
    const hood = this.hoods.get(nodeId);
    if (hood !== undefined) {
      // The district's origin is the hub (same world x/z as the governorate-level marker); the camera
      // looks at the centre of the hub + lots bounding box so the whole district sits in the clear viewport.
      let minX = hood.hub[0];
      let maxX = hood.hub[0];
      let minZ = hood.hub[1];
      let maxZ = hood.hub[1];
      for (const house of this.houses.values()) {
        if (house.node.parentId !== nodeId) continue;
        minX = Math.min(minX, house.lot[0]);
        maxX = Math.max(maxX, house.lot[0]);
        minZ = Math.min(minZ, house.lot[1]);
        maxZ = Math.max(maxZ, house.lot[1]);
      }
      const cx = (minX + maxX) / 2;
      const cz = (minZ + maxZ) / 2;
      const reach = Math.max(Math.hypot(maxX - minX, maxZ - minZ) / 2, 0.06);
      const d = MathUtils.clamp(this.fitDistance(reach + 0.045) * 0.8, 0.3, 3);
      // Keep the district clear of side panels (e.g. the open Urgent Incidents list): centre it in the free width.
      let freeRight = this.width;
      let freeLeft = 0;
      for (const rect of this.hudRects) {
        if (rect.t > this.height * 0.55 || rect.b < this.height * 0.45) continue;
        if (rect.l > this.width * 0.5) freeRight = Math.min(freeRight, rect.l);
        else if (rect.r < this.width * 0.5) freeLeft = Math.max(freeLeft, rect.r);
      }
      const ndc = ((freeLeft + freeRight) / 2 - this.width / 2) / (this.width / 2);
      const shift = -ndc * d * Math.tan(MathUtils.degToRad(FOV / 2)) * this.camera.aspect;
      return { x: cx + shift, z: cz + d * 0.03, logD: Math.log(d), az: 0, polar: flatPolar('neighborhood') };
    }
    const house = this.houses.get(nodeId);
    if (house !== undefined) return { x: house.lot[0], z: house.lot[1], logD: Math.log(0.2), az: 0, polar: flatPolar('neighborhood') };
    return null;
  }

  private applyPose(pose: CameraPose) {
    this.tx.set(pose.x);
    this.tz.set(pose.z);
    this.logD.set(pose.logD);
    this.az.set(pose.az);
    this.polar.set(pose.polar);
  }

  /** Wheel zoom stays inside the current tier: tiers change only through clicks, breadcrumbs, Back or Esc. */
  private clampTier() {
    if (!this.legacy) {
      this.logD.goal = MathUtils.clamp(this.logD.goal, this.tierBand[0], this.tierBand[1]);
      return;
    }
    const [lo, hi] =
      this.level === 'country'
        ? [Math.log(LEVEL_REGION_BELOW_KM * 1.02), Infinity]
        : this.level === 'region'
          ? [Math.log(LEVEL_STREET_BELOW_KM * 1.02), Math.log(LEVEL_REGION_BELOW_KM * 0.97)]
          : [Math.log(MIN_DIST), Math.log(LEVEL_STREET_BELOW_KM * 0.97)];
    this.logD.goal = MathUtils.clamp(this.logD.goal, lo, hi);
  }

  private markInput() {
    this.userMoved = true;
    this.lastInput = performance.now();
  }

  private clampGoals() {
    const pad = BOUNDS_PAD;
    this.tx.goal = MathUtils.clamp(this.tx.goal, COUNTRY_BOUNDS.minX - pad, COUNTRY_BOUNDS.maxX + pad);
    this.tz.goal = MathUtils.clamp(this.tz.goal, COUNTRY_BOUNDS.minZ - pad, COUNTRY_BOUNDS.maxZ + pad);
    const country = this.countryDistance();
    this.logD.goal = MathUtils.clamp(this.logD.goal, Math.log(MIN_DIST), Math.log(Math.min(MAX_DIST, country * 1.2)));
    this.polar.goal = MathUtils.clamp(this.polar.goal, 0.02, 1.22);
    // Zoomed far out, the target is drawn back to the centre so Tunisia stays framed.
    const far = MathUtils.clamp((Math.exp(this.logD.goal) - LEVEL_REGION_BELOW_KM) / Math.max(1, country - LEVEL_REGION_BELOW_KM), 0, 1);
    this.tx.goal = MathUtils.lerp(this.tx.goal, COUNTRY_BOUNDS.centerX, far);
    this.tz.goal = MathUtils.lerp(this.tz.goal, COUNTRY_BOUNDS.centerZ, far);
  }

  private derivedFocus(): NodeId | null {
    const snapshot = this.snapshot;
    if (snapshot === null) return null;
    if (this.level === 'country') return snapshot.rootId;
    const x = this.tx.x;
    const z = this.tz.x;
    if (this.level === 'neighborhood') {
      let best: HoodInfo | undefined;
      let bestD = Infinity;
      for (const hood of this.hoods.values()) {
        const d = Math.hypot(hood.hub[0] - x, hood.hub[1] - z);
        if (d < bestD) {
          bestD = d;
          best = hood;
        }
      }
      if (best !== undefined && bestD < 4) return best.node.id;
    }
    const shape = governorateAt(x, z);
    const gov = shape === undefined ? -1 : GOVERNORATES.indexOf(shape);
    const region = this.regionByGov.get(gov);
    if (region !== undefined) return region.node.id;
    let nearest: RegionInfo | undefined;
    let nearestD = Infinity;
    for (const candidate of this.regions.values()) {
      const d = Math.hypot(candidate.center[0] - x, candidate.center[1] - z);
      if (d < nearestD) {
        nearestD = d;
        nearest = candidate;
      }
    }
    return nearest?.node.id ?? snapshot.rootId;
  }

  /* ------------------------------------------------------------- Input */
  private readonly onContextMenu = (event: Event) => event.preventDefault();

  private readonly onPointerDown = (event: PointerEvent) => {
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, button: event.button, mod: event.shiftKey || event.ctrlKey || event.metaKey || event.altKey });
    this.flight = null;
    this.pinch = null;
    this.container.focus({ preventScroll: true });
  };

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
      this.handlePinch();
      return;
    }
    if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) < 4) return;
    this.clearHover();
    if (pointer.button === 2 || pointer.mod) {
      this.az.goal -= dx * 0.0055;
      this.polar.goal += dy * 0.004;
      if (this.polar.goal > 0.06) this.flat = false;
    } else {
      this.pan(dx, dy);
    }
    this.clampGoals();
    this.markInput();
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
      this.markInput();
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
      if (!this.legacy) {
        const target = this.pickTier(event.clientX - rect.left, event.clientY - rect.top);
        if (target !== null) this.callbacks.onTierPick?.(target);
        else if (this.tier.level > 1) this.callbacks.onBackdrop?.();
        return;
      }
      const hit = this.pick(event.clientX - rect.left, event.clientY - rect.top);
      if (hit !== null) this.callbacks.onPick(hit);
      else if (this.level !== 'country') this.callbacks.onBackdrop?.();
    }
  };

  private readonly onPointerLeave = () => {
    this.pendingHover = null;
    this.clearHover();
  };

  private readonly onWheel = (event: WheelEvent) => {
    event.preventDefault();
    this.flight = null;
    this.clearHover();
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * this.height : event.deltaY;
    const before = this.logD.goal;
    this.logD.goal = before + MathUtils.clamp(delta, -90, 90) * 0.0011;
    this.clampTier();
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
    this.markInput();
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
    this.flight = null;
    this.clampTier();
    this.clampGoals();
    this.markInput();
  };

  private groundPoint(x: number, y: number): Vector3 | null {
    this.raycaster.setFromCamera(tmpNdc.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    return this.raycaster.ray.intersectPlane(tmpPlane.set(UP, -this.ty.x), tmpLabel);
  }

  /* ------------------------------------------------------------- Picking */
  private pick(x: number, y: number): SceneHit | null {
    this.raycaster.setFromCamera(tmpNdc.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    const targets: Object3D[] = [];
    if (this.level === 'neighborhood') {
      for (const mesh of [this.houseBodies, this.houseRoofs, this.transformers]) if (mesh !== null) targets.push(mesh);
    }
    if (this.level === 'region' && this.hoodDisks !== null) targets.push(this.hoodDisks);
    targets.push(...this.govMeshes);
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    if (hit === undefined) return null;
    const object = hit.object;
    const index = hit.instanceId;
    if (index !== undefined) {
      if (object === this.houseBodies || object === this.houseRoofs) return { nodeId: this.houseOrder[index] ?? null, iso: null };
      if (object === this.hoodDisks || object === this.transformers) return { nodeId: this.hoodOrder[index] ?? null, iso: null };
    }
    const gov = (object.userData as { gov?: number }).gov;
    // At street level the ground is not a target: only homes and hubs are.
    if (gov === undefined || this.level === 'neighborhood') return null;
    const region = this.regionByGov.get(gov);
    return { nodeId: region?.node.id ?? null, iso: GOVERNORATES[gov]?.iso ?? null };
  }

  /** Ladder picking: governorate meshes at levels 1–2, delegation / sector tiles and buildings below. */
  private pickTier(x: number, y: number): TierTarget | null {
    this.raycaster.setFromCamera(tmpNdc.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    const level = this.tier.level;
    if (level <= 2) {
      const hit = this.raycaster.intersectObjects(this.govMeshes, false)[0];
      const gov = (hit?.object.userData as { gov?: number } | undefined)?.gov;
      if (gov === undefined) return null;
      if (level === 1) {
        const zone = this.govDispatch[gov];
        return zone === null || zone === undefined ? null : { kind: 'dispatch', id: zone };
      }
      if (this.tierGovSet()?.has(gov) !== true) return null;
      const region = this.regionByGov.get(gov);
      return region === undefined ? null : { kind: 'governorate', id: region.node.id };
    }
    return this.tierLayer.pick(this.raycaster, level);
  }

  private hoverTier(x: number, y: number) {
    const hit = this.pickTier(x, y);
    const key = hit === null ? '' : `${hit.kind}:${hit.id}`;
    const prev = this.tierHover === null ? '' : `${this.tierHover.kind}:${this.tierHover.id}`;
    if (key === prev) return;
    this.tierHover = hit;
    const set = new Set<number>();
    if (hit?.kind === 'dispatch') for (const g of this.dispatchGovs.get(hit.id) ?? []) set.add(g);
    else if (hit?.kind === 'governorate') {
      const g = this.regions.get(hit.id)?.gov;
      if (g !== undefined) set.add(g);
    }
    this.hoverSet = set;
    this.updateGovGoals();
    this.tierLayer.setHover(hit);
    this.renderer.domElement.style.cursor = hit === null ? '' : 'pointer';
    if (this.hoverEnabled) this.callbacks.onTierHover?.(hit, x, y);
  }

  private clearHover() {
    if (this.tierHover !== null) {
      this.tierHover = null;
      this.hoverSet = new Set();
      this.updateGovGoals();
      this.tierLayer.setHover(null);
      this.renderer.domElement.style.cursor = '';
      this.callbacks.onTierHover?.(null, 0, 0);
    }
    if (this.hoverKey === null) return;
    this.hoverKey = null;
    this.hoverGov = -1;
    this.updateGovGoals();
    this.renderer.domElement.style.cursor = '';
    this.callbacks.onHover(null, 0, 0);
  }

  /**
   * Idle hover picking: throttled to ~25 Hz, skipped entirely while the camera
   * orbits, pans, zooms or flies, and React is told only when the target changes.
   */
  private processHover(now: number, moving: boolean) {
    const pending = this.pendingHover;
    if (pending === null || this.pointers.size > 0 || moving || now - this.lastHoverPick < HOVER_INTERVAL_MS) return;
    this.pendingHover = null;
    this.lastHoverPick = now;
    if (!this.legacy) {
      this.hoverTier(pending.x, pending.y);
      return;
    }
    const hit = this.pick(pending.x, pending.y);
    if (hit === null) {
      this.clearHover();
      return;
    }
    const key = hit.nodeId ?? hit.iso ?? '';
    const gov = this.level === 'country' && hit.iso !== null ? GOVERNORATES.findIndex((shape) => shape.iso === hit.iso) : -1;
    if (gov !== this.hoverGov) {
      this.hoverGov = gov;
      this.updateGovGoals();
    }
    if (key === this.hoverKey) return;
    this.hoverKey = key;
    this.renderer.domElement.style.cursor = hit.nodeId !== null ? 'pointer' : '';
    if (this.hoverEnabled) this.callbacks.onHover(hit, pending.x, pending.y);
  }

  private updateSelection() {
    const house = this.selectedHouse === null ? undefined : this.houses.get(this.selectedHouse);
    this.selection.visible = house !== undefined && this.level === 'neighborhood';
    if (house === undefined) return;
    this.selection.position.set(house.lot[0], this.topOf(house.gov) + 0.0008, house.lot[1]);
    this.selection.scale.setScalar(0.017);
  }

  /* ------------------------------------------------------------- Frame */
  /** Beacons: rings expand and fade, pins bob and spin. Reuses scratch objects (no per-frame allocation). */
  private animateBeacons(time: number) {
    const phase = this.reducedMotion ? 0.35 : (time % 1.8) / 1.8;
    for (const group of this.beaconRings) {
      const s = group.size * (2 + phase * 5);
      group.base.forEach((base, i) => {
        tmpMatrix.compose(tmpPos.setFromMatrixPosition(base), tmpQuat.identity(), tmpScale.set(s, s, s));
        group.mesh.setMatrixAt(i, tmpMatrix);
      });
      group.mesh.instanceMatrix.needsUpdate = true;
      group.material.opacity = 0.7 * (1 - phase) * (this.layerByObject.get(group.mesh)?.fade ?? 1);
    }
    const bob = this.reducedMotion ? 0 : Math.sin(time * 3) * 0.25;
    tmpQuat.setFromAxisAngle(UP, time * 1.2);
    for (const group of this.beaconPins) {
      group.base.forEach((base, i) => {
        tmpPos.setFromMatrixPosition(base);
        tmpPos.y += bob * group.size;
        tmpMatrix.compose(tmpPos, tmpQuat, tmpScale.set(group.size, group.size * 1.6, group.size));
        group.mesh.setMatrixAt(i, tmpMatrix);
      });
      group.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Continuous level weights from the (damped) camera distance: soft bands around each threshold. */
  private updateWeights() {
    const ln = this.logD.x;
    const street = 1 - smoothstep(Math.log(LEVEL_STREET_BELOW_KM * 0.7), Math.log(LEVEL_STREET_BELOW_KM * 1.45), ln);
    const country = smoothstep(Math.log(LEVEL_REGION_BELOW_KM * 0.8), Math.log(LEVEL_REGION_BELOW_KM * 1.25), ln);
    this.weights.street = street;
    this.weights.country = country;
    this.weights.region = (1 - street) * (1 - country);
  }

  private layerWeight(level: Layer['level']): number {
    if (!this.legacy) {
      // Ladder: only the HTB backbone / substation layer survives, fading out below the dispatch zone.
      const t = this.tier.level;
      return level === 'country' ? (t === 1 ? 1 : t === 2 ? 0.9 : 0) : 0;
    }
    const w = this.weights;
    return level === 'country' ? w.country : level === 'region' ? w.region : level === 'neighborhood' ? w.street : 1 - w.street;
  }

  /** Governorate under the camera target, recomputed only when the target moved. */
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

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    if (!this.reducedMotion) this.time += dt;

    // Camera: fly-to tween (cancelled by any user input) or exponential damping toward the goals.
    const flight = this.flight;
    if (flight !== null) {
      const t = Math.min(1, (now - flight.start) / flight.duration);
      this.flightProgress = t;
      const e = t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
      const logD = MathUtils.lerp(flight.from.logD, flight.to.logD, e) + flight.bump * Math.sin(Math.PI * e);
      // A dive moves the look-at point in proportion to the camera distance still to cover, so the
      // destination keeps a steady screen position all the way in (and out again on the reverse).
      let u = e;
      if (flight.dive) {
        const d0 = Math.exp(flight.from.logD);
        u = MathUtils.clamp((d0 - Math.exp(logD)) / (d0 - Math.exp(flight.to.logD)), 0, 1);
      }
      this.applyPose({
        x: MathUtils.lerp(flight.from.x, flight.to.x, u),
        z: MathUtils.lerp(flight.from.z, flight.to.z, u),
        logD,
        az: MathUtils.lerp(flight.from.az, flight.to.az, e),
        polar: MathUtils.lerp(flight.from.polar, flight.to.polar, e),
      });
      if (t >= 1) this.flight = null;
    } else {
      this.flightProgress = 1;
      this.tx.step(dt, DAMP_MOVE);
      this.tz.step(dt, DAMP_MOVE);
      this.logD.step(dt, DAMP_MOVE);
      this.az.step(dt, DAMP_TURN);
      this.polar.step(dt, DAMP_TURN);
    }
    // Orbit on the plateau the camera looks at; at street level, on the focused governorate
    // (homes sit on it even where a lot is close to a neighbouring, lower governorate).
    const ladderGov = this.tier.level >= 3 ? this.govIndexOfRegion(this.tier.governorateId) : -1;
    const ground = this.legacy ? (this.level === 'neighborhood' && this.focusGov !== -1 ? this.focusGov : this.groundGov(this.tx.x, this.tz.x)) : ladderGov !== -1 ? ladderGov : this.groundGov(this.tx.x, this.tz.x);
    this.ty.goal = (ground === -1 ? BASE_HEIGHT : this.topOf(ground)) + (this.legacy ? 0 : this.tierLayer.groundOffset(this.tier.level));
    this.ty.step(dt, flight !== null ? 16 : 8);

    const d = Math.exp(this.logD.x);
    const level = levelForDistance(d);
    if (level !== this.level) {
      this.level = level;
      if (!this.flat && flight === null && this.legacy) this.polar.goal = LEVEL_POLAR[level];
      this.updateGovGoals();
      this.updateSelection();
      // Discrete tier change: the only per-zoom React notification.
      this.callbacks.onLevel(level);
    }

    const sinP = Math.sin(this.polar.x);
    // Never let the camera sit inside a plateau: lift above the highest of the eased target and the goal.
    const plateauTop = Math.max(this.ty.x, this.ty.goal);
    const camY = Math.max(this.ty.x + d * Math.cos(this.polar.x), plateauTop + Math.max(0.004, d * 0.06));
    this.camera.position.set(this.tx.x + d * sinP * Math.sin(this.az.x), camY, this.tz.x + d * sinP * Math.cos(this.az.x));
    this.camera.lookAt(this.tx.x, this.ty.x, this.tz.x);
    this.camera.near = Math.max(0.004, d * 0.02);
    this.camera.far = d * 40 + 600;
    this.camera.updateProjectionMatrix();
    const fog = this.scene.fog as Fog;
    fog.near = d * 3;
    fog.far = d * 28 + 300;
    this.sun.target.position.set(this.tx.x, 0, this.tz.x);
    this.sun.position.set(this.tx.x - 450, 1000, this.tz.x + 650);

    // Settle → report the framed area (user navigation only).
    const moving = flight !== null || this.pointers.size > 0 || this.tx.busy || this.tz.busy || this.logD.busy || this.az.busy || this.polar.busy;
    if (!moving && this.userMoved && now - this.lastInput > 220) {
      this.userMoved = false;
      const focus = this.legacy ? this.derivedFocus() : null;
      if (focus !== null && focus !== this.lastReport) {
        this.lastReport = focus;
        this.callbacks.onSettle(focus);
      }
    }

    // Level layers cross-fade with continuous weights: opacity only, no material recompiles.
    this.updateWeights();
    const k = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 14);
    for (const layer of this.layers) {
      layer.fade += (this.layerWeight(layer.level) - layer.fade) * k;
      if (layer.fade < 0.004) layer.fade = 0;
      layer.object.visible = layer.fade > 0.012;
      if (!layer.managed || !layer.object.visible) continue;
      layer.materials.forEach((material, i) => {
        const opacity = (layer.base[i] ?? 1) * layer.fade;
        if (material instanceof ShaderMaterial) {
          const uniform = material.uniforms.uOpacity;
          if (uniform !== undefined) uniform.value = opacity;
        } else {
          material.opacity = opacity;
        }
      });
    }
    for (const material of this.flowMaterials) {
      const uniform = material.uniforms.uTime;
      if (uniform !== undefined) uniform.value = this.time * 0.6;
    }
    for (const material of this.tierFlowMaterials) {
      const uniform = material.uniforms.uTime;
      if (uniform !== undefined) uniform.value = this.time * 0.6;
    }
    this.tierLayer.update(dt, this.time, this.reducedMotion);
    if (this.pulse !== null) {
      const left = this.pulse.until - now;
      if (left <= 0) this.clearPulse();
      else {
        const uniforms = this.pulse.mesh.material.uniforms;
        if (uniforms.uTime !== undefined) uniforms.uTime.value = this.time * 0.6;
        if (uniforms.uOpacity !== undefined) uniforms.uOpacity.value = Math.min(1, left / 1000) * this.weights.street;
      }
    }
    const kc = 1 - Math.exp(-dt * 10);
    this.govMeshes.forEach((mesh, i) => {
      const goal = this.govColor[i];
      const lift = this.govLift[i];
      if (goal === undefined || lift === undefined) return;
      mesh.material[0]?.color.lerp(goal.top, kc);
      mesh.material[1]?.color.lerp(goal.side, kc);
      lift.goal = this.legacy && i === this.hoverGov && level === 'country' ? 4 : 0;
      lift.step(dt, 12);
      mesh.position.y = lift.x;
    });
    this.animateBeacons(this.time);
    this.processHover(now, moving);
    this.renderer.render(this.scene, this.camera);
    this.placeLabels();
  };

  /**
   * Projects HUD labels with direct DOM writes (transform/opacity only, sizes cached).
   *
   * Tier scoping: national = governorate names only; governorate = the focused
   * governorate's delegation + substation pills; street = the focused district's hub
   * and its incident / selected homes. Anchors are the real rendered tops
   * (plateau, hub tank, roof). A 2D box solver tests every pill against the
   * placed pills and the live HUD rectangles, tries small bounded nudges (with a
   * 1 px leader line + anchor dot back to the true point) and hides a pill that
   * still cannot fit instead of overprinting. Focus / alerting pills claim slots first.
   */
  private placeLabels() {
    if (!this.legacy) {
      for (const label of this.labels) this.hideLabel(label);
      this.placeTierLabels();
      return;
    }
    for (const label of this.tierLabels) this.hideTierLabel(label);
    if (this.labels.length === 0) return;
    const placed = this.placed;
    placed.length = 0;
    const area = this.focusId === null ? null : this.areaOf(this.focusId);
    for (const label of this.labels) {
      const weight = this.labelWeight(label);
      if (weight < 0.05 || !this.labelActive(label, area) || !this.labelPosition(label)) {
        this.hideLabel(label);
        continue;
      }
      tmpLabel.project(this.camera);
      if (tmpLabel.z >= 1 || Math.abs(tmpLabel.x) > 1.02 || Math.abs(tmpLabel.y) > 1.02) {
        this.hideLabel(label);
        continue;
      }
      const state = this.snapshot?.nodes[label.nodeId]?.state;
      const rank = label.nodeId === area || label.nodeId === this.selectedHouse ? 0 : state !== undefined && ALERT_STATES.has(state) ? 1 : 2;
      placed.push({ x: ((tmpLabel.x + 1) / 2) * this.width, y: ((1 - tmpLabel.y) / 2) * this.height, label, rank });
    }
    placed.sort((p, q) => p.rank - q.rank);
    const shown = this.shownBoxes;
    shown.length = 0;
    const hud = this.hudRects;
    const W = this.width;
    const H = this.height;
    const collides = (l: number, t: number, r: number, b: number) =>
      l < 2 || t < 2 || r > W - 2 || b > H - 2 || shown.some((o) => l < o.r && r > o.l && t < o.b && b > o.t) || hud.some((o) => l < o.r && r > o.l && t < o.b && b > o.t);
    let leaders = 0;
    for (const item of placed) {
      const { label } = item;
      const pw = label.w + 4;
      const ph = label.h + 3;
      // Candidate nudges, nearest first, bounded (≤ 3 rows, one column either side).
      const reach = label.show === 'country' ? 4 : 3;
      const slots: [number, number][] = [[0, 0]];
      for (let k = 1; k <= reach; k += 1) {
        const dy = k * (label.h + 4);
        const dx = label.w * 0.5 + 8 + (k - 1) * 8;
        slots.push([0, -dy], [0, dy], [dx, -dy], [-dx, -dy], [dx, dy], [-dx, dy]);
        if (k === 1) slots.push([dx, 0], [-dx, 0]);
      }
      slots.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
      let slot: [number, number] | null = null;
      for (const candidate of slots) {
        const cx = item.x + candidate[0];
        const bottom = item.y + candidate[1] - LABEL_LIFT;
        if (!collides(cx - pw / 2, bottom - ph, cx + pw / 2, bottom + 1)) {
          slot = candidate;
          break;
        }
      }
      if (slot === null) {
        this.hideLabel(label);
        continue;
      }
      const lx = item.x + slot[0];
      const ly = item.y + slot[1];
      const bottom = ly - LABEL_LIFT;
      shown.push({ l: lx - pw / 2, t: bottom - ph, r: lx + pw / 2, b: bottom + 1 });
      const transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0) translate(-50%, -100%)`;
      if (transform !== label.transform) {
        label.transform = transform;
        label.el.style.transform = transform;
      }
      const opacity = Math.round(MathUtils.clamp((this.labelWeight(label) - 0.05) / 0.6, 0, 1) * 20) / 20;
      if (opacity !== label.opacity) {
        label.opacity = opacity;
        label.el.style.opacity = String(opacity);
      }
      if (!label.shown) {
        label.shown = true;
        label.el.style.visibility = 'visible';
      }
      // Nudged pill: crisp leader + dot back to the true geographic point.
      if (slot[0] !== 0 || slot[1] !== 0) this.drawLeader(leaders++, item.x, item.y, lx - label.w / 2, bottom - label.h, lx + label.w / 2, bottom, opacity);
    }
    for (let i = leaders; i < this.leaderUsed; i += 1) this.leaderOff(i);
    this.leaderUsed = leaders;
  }

  private hideTierLabel(label: TierLabelEntry) {
    if (!label.shown) return;
    label.shown = false;
    label.el.style.visibility = 'hidden';
  }

  /** World anchor (the real rendered top face) of a ladder label. */
  private tierAnchor(label: TierLabelEntry, out: Vector3): boolean {
    if (label.kind === 'dispatch') {
      const a = this.dispatchAnchors.get(label.id);
      if (a === undefined) return false;
      out.set(a.x, this.topOf(a.gov) + 0.02, a.z);
      return true;
    }
    if (label.kind === 'governorate') {
      const region = this.regions.get(label.id);
      if (region === undefined) return false;
      out.set(region.center[0], this.topOf(region.gov) + 0.02, region.center[1]);
      return true;
    }
    return this.tierLayer.anchor(label.kind, label.id, out);
  }

  /**
   * Ladder labels: React renders only what the current level allows (3–7 pills), the scene glues
   * each to its true top face. Plateau labels centre on the polygon's interior centre
   * (translate -50% / -50%); transformer and building pills sit on their roofs. Pills avoid the
   * HUD and each other with a bounded vertical nudge (leader line back to the anchor).
   */
  private placeTierLabels() {
    const W = this.width;
    const H = this.height;
    const hud = this.hudRects;
    const shown = this.shownBoxes;
    shown.length = 0;
    const fadeIn = this.reducedMotion ? 1 : MathUtils.clamp((this.flightProgress - 0.45) / 0.45, 0, 1);
    let leaders = 0;
    const collides = (l: number, t: number, r: number, b: number) =>
      l < 2 || t < 2 || r > W - 2 || b > H - 2 || shown.some((o) => l < o.r && r > o.l && t < o.b && b > o.t) || hud.some((o) => l < o.r && r > o.l && t < o.b && b > o.t);
    for (const label of this.tierLabels) {
      if (!this.tierAnchor(label, tmpLabel)) {
        this.hideTierLabel(label);
        continue;
      }
      tmpLabel.project(this.camera);
      if (tmpLabel.z >= 1 || Math.abs(tmpLabel.x) > 1.02 || Math.abs(tmpLabel.y) > 1.02) {
        this.hideTierLabel(label);
        continue;
      }
      const sx = ((tmpLabel.x + 1) / 2) * W;
      const sy = ((1 - tmpLabel.y) / 2) * H;
      const flush = label.kind !== 'poste' && label.kind !== 'building';
      const pw = label.w + 4;
      const ph = label.h + 3;
      const step = ph + 3;
      const nudges = flush ? [0, -step, step, -2 * step, 2 * step] : [0, -step, -2 * step];
      let placedDy: number | null = null;
      for (const dy of nudges) {
        const cy = flush ? sy + dy : sy - LABEL_LIFT - ph / 2 + dy;
        if (!collides(sx - pw / 2, cy - ph / 2, sx + pw / 2, cy + ph / 2)) {
          placedDy = dy;
          break;
        }
      }
      if (placedDy === null) {
        this.hideTierLabel(label);
        continue;
      }
      const cy = flush ? sy + placedDy : sy - LABEL_LIFT - ph / 2 + placedDy;
      shown.push({ l: sx - pw / 2, t: cy - ph / 2, r: sx + pw / 2, b: cy + ph / 2 });
      const transform = `translate3d(${sx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      if (transform !== label.transform) {
        label.transform = transform;
        label.el.style.transform = transform;
      }
      const opacity = Math.round(fadeIn * 20) / 20;
      if (opacity !== label.opacity) {
        label.opacity = opacity;
        label.el.style.opacity = String(opacity);
      }
      if (!label.shown) {
        label.shown = true;
        label.el.style.visibility = 'visible';
      }
      if (placedDy !== 0) this.drawLeader(leaders++, sx, sy, sx - label.w / 2, cy - label.h / 2, sx + label.w / 2, cy + label.h / 2, opacity);
    }
    for (let i = leaders; i < this.leaderUsed; i += 1) this.leaderOff(i);
    this.leaderUsed = leaders;
  }

  private labelWeight(label: LabelEntry): number {
    return label.show === 'country' ? this.weights.country : label.show === 'region' ? this.weights.region : this.weights.street;
  }

  /** Strict tier scoping: which labels may exist at the current focus. */
  private labelActive(label: LabelEntry, area: NodeId | null): boolean {
    if (label.show === 'country') return true;
    if (label.show === 'region') return label.gov === this.focusGov;
    if (label.anchor === 'house') return label.parent === area || label.nodeId === this.selectedHouse;
    return label.nodeId === area;
  }

  private hideLabel(label: LabelEntry) {
    if (!label.shown) return;
    label.shown = false;
    label.el.style.visibility = 'hidden';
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
  }

  /** Writes the label's world anchor (the real rendered top of what it names) into `tmpLabel`. */
  private labelPosition(label: LabelEntry): boolean {
    if (label.anchor === 'house') {
      const house = this.houses.get(label.nodeId);
      if (house === undefined) return false;
      tmpLabel.set(house.lot[0], this.topOf(house.gov) + house.bodyH + ROOF_H + 0.0015, house.lot[1]);
      return true;
    }
    if (label.anchor === 'hub') {
      const hood = this.hoods.get(label.nodeId);
      if (hood === undefined) return false;
      tmpLabel.set(hood.hub[0], this.topOf(hood.gov) + TRANSFORMER_H + 0.002, hood.hub[1]);
      return true;
    }
    const region = this.regions.get(label.nodeId);
    if (region !== undefined) {
      if (label.anchor === 'station') tmpLabel.set(region.station[0], this.topOf(region.gov) + 1.6 * this.hwScale(region.gov), region.station[1]);
      else tmpLabel.set(region.center[0], this.topOf(region.gov) + (this.govMeshes[region.gov]?.position.y ?? 0) + 0.4, region.center[1]);
      return true;
    }
    const hood = this.hoods.get(label.nodeId);
    if (hood !== undefined) {
      tmpLabel.set(hood.hub[0], this.topOf(hood.gov) + 1.1 * this.hwScale(hood.gov), hood.hub[1]);
      return true;
    }
    return false;
  }
}
