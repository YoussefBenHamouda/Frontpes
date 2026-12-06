/**
 * Three.js engine for the supervisor Grid Map: a sculptural 3D relief of
 * Tunisia only (no basemap, no tiles, no neighbouring countries).
 * ---------------------------------------------------------------------------
 *   National      24 extruded governorates (height ∝ feeder load), substations
 *                 and flowing transmission arcs between neighbouring substations.
 *   Governorate   Focused governorate stays lit, others recede; delegation hubs
 *                 and flowing feeders from the regional substation.
 *   Street        Street strips per block, instanced houses facing the street,
 *                 gabled roofs, angled PV on prosumers, high-load bands,
 *                 pulsing incident beacons and service drops.
 * This module is only reached through a dynamic import, so `three` lives in its
 * own lazy chunk. Every colour comes from CSS tokens (mapTheme.ts); positions
 * come from the grid snapshot (`geo`, `feeder`, `block`).
 */
import {
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DynamicDrawUsage,
  ExtrudeGeometry,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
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
import type { AreaNode, GridSnapshot, HouseNode, NodeId, NodeState } from '@/types';
import { NODE_STATES } from '@/types';
import { COUNTRY_BOUNDS, GOVERNORATES, governorateAt, levelForDistance, project, type MapLevel, type XZ } from './mapGeo';
import { LEVEL_REGION_BELOW_KM } from './mapMeta';
import type { MapPalette } from './mapTheme';

/* ================================================================ Constants */
const FOV = 34;
const MIN_DIST = 0.12;
const MAX_DIST = 1900;
const BASE_HEIGHT = 3;
const LOAD_HEIGHT = 10;
const PLINTH = 3.5;
const BOUNDS_PAD = 40;
const LEVEL_POLAR: Readonly<Record<MapLevel, number>> = { country: 0.58, region: 0.82, neighborhood: 0.98 };
const ALERT_STATES: ReadonlySet<NodeState> = new Set(['ai_anomaly', 'confirmed_fault', 'power_off', 'under_investigation']);

/* House footprint (km). Lots are 34 m apart along the street, rows 32 m apart. */
const HOUSE_W = 0.02;
const HOUSE_D = 0.014;
const HOUSE_H = { standard: 0.0068, high_load: 0.0115, prosumer: 0.0075 } as const;
const ROOF_H = 0.0055;
const STREET_W = 0.011;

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
}

/* ================================================================== Spring */
/** Critically damped spring (implicit integration, stable at any frame rate). */
class Spring {
  x: number;
  v = 0;
  goal: number;
  constructor(value: number) {
    this.x = value;
    this.goal = value;
  }
  step(dt: number, omega: number) {
    const f = 1 + 2 * dt * omega;
    const oo = omega * omega;
    const hoo = dt * oo;
    const hhoo = dt * hoo;
    const detInv = 1 / (f + hhoo);
    const x = (f * this.x + dt * this.v + hhoo * this.goal) * detInv;
    const v = (this.v + hoo * (this.goal - this.x)) * detInv;
    this.x = x;
    this.v = v;
  }
  set(value: number) {
    this.x = value;
    this.goal = value;
    this.v = 0;
  }
  get busy(): boolean {
    return Math.abs(this.goal - this.x) > 1e-4 || Math.abs(this.v) > 1e-3;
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
  readonly start: number;
  readonly duration: number;
  readonly report: NodeId;
}

/* =================================================================== Flow shader */
const FLOW_VERTEX = /* glsl */ `
attribute float aState;
attribute float aGroup;
attribute float aLen;
uniform vec3 uColors[6];
uniform float uFocus;
varying float vDist;
varying vec3 vColor;
varying float vDim;
void main() {
  vDist = uv.x * aLen;
  vColor = uColors[int(aState + 0.5)];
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
void main() {
  float phase = fract(vDist / uDash - uTime);
  float pulse = smoothstep(0.0, 0.18, phase) * (1.0 - smoothstep(0.32, 0.62, phase));
  vec3 color = mix(vColor, uGlow, pulse * 0.55);
  color = mix(color, uDimColor, vDim * 0.8);
  float alpha = uOpacity * (0.5 + 0.5 * pulse) * (1.0 - vDim * 0.65);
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
      uColors: { value: NODE_STATES.map(() => new Color()) },
      uFocus: { value: -1 },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uDash: { value: dashKm },
      uGlow: { value: new Color() },
      uDimColor: { value: new Color() },
    },
  });
}

function stateIndex(state: NodeState): number {
  return NODE_STATES.indexOf(state);
}

/** Adds the flow attributes to a geometry (one value per vertex). */
function tagFlow(geometry: BufferGeometry, state: NodeState, group: number, lengthKm: number): BufferGeometry {
  const count = geometry.getAttribute('position').count;
  const fill = (value: number) => new BufferAttribute(new Float32Array(count).fill(value), 1);
  geometry.setAttribute('aState', fill(stateIndex(state)));
  geometry.setAttribute('aGroup', fill(group));
  geometry.setAttribute('aLen', fill(lengthKm));
  geometry.deleteAttribute('normal');
  return geometry;
}

/* ================================================================ Scene data */
interface RegionInfo {
  readonly node: AreaNode;
  readonly gov: number;
  readonly center: XZ;
  readonly radius: number;
  readonly station: XZ;
}

interface HoodInfo {
  readonly node: AreaNode;
  readonly gov: number;
  readonly hub: XZ;
  readonly radius: number;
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
  readonly gov: number;
}

interface Layer {
  readonly object: Object3D;
  readonly level: MapLevel | 'region+country';
  fade: number;
}

const tmpMatrix = new Matrix4();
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
  private readonly govBorders: LineLoop<BufferGeometry, LineBasicMaterial>[][] = [];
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
  private flowMaterials: ShaderMaterial[] = [];
  private snapshot: GridSnapshot | null = null;
  private regions = new Map<NodeId, RegionInfo>();
  private regionByGov = new Map<number, RegionInfo>();
  private hoods = new Map<NodeId, HoodInfo>();
  private houses = new Map<NodeId, HouseInfo>();
  private hoodOrder: NodeId[] = [];
  private houseOrder: NodeId[] = [];
  private substations: InstancedMesh | null = null;
  private hoodDisks: InstancedMesh | null = null;
  private transformers: InstancedMesh | null = null;
  private houseBodies: InstancedMesh | null = null;
  private houseRoofs: InstancedMesh | null = null;
  private panels: InstancedMesh | null = null;
  private bands: InstancedMesh | null = null;
  private streets: InstancedMesh | null = null;
  private beaconPins: { mesh: InstancedMesh; base: Matrix4[]; level: MapLevel; size: number }[] = [];
  private beaconRings: { mesh: InstancedMesh; base: Matrix4[]; level: MapLevel; size: number; material: MeshBasicMaterial }[] = [];
  private selection: Mesh<RingGeometry, MeshBasicMaterial>;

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
    this.scene.add(this.hemi, this.sun, this.sun.target, this.ambient, this.relief, this.dynamic);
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
    disposeObject(this.scene);
    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    canvas.remove();
  }

  private resize() {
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
    GOVERNORATES.forEach((gov, index) => {
      const shapes = gov.rings.map((ring) => {
        const shape = new Shape();
        ring.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
        shape.closePath();
        return shape;
      });
      plinthShapes.push(...shapes);
      const geometry = new ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: false });
      geometry.rotateX(-Math.PI / 2);
      const top = new MeshStandardMaterial({ roughness: 0.86, metalness: 0.02 });
      const side = new MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
      const mesh = new Mesh(geometry, [top, side]);
      mesh.scale.y = BASE_HEIGHT;
      mesh.userData = { gov: index };
      const borders = gov.rings.map((ring) => {
        const points = new Float32Array(ring.length * 3);
        ring.forEach(([x, z], i) => points.set([x, 1.002, z], i * 3));
        const line = new LineLoop(new BufferGeometry().setAttribute('position', new BufferAttribute(points, 3)), new LineBasicMaterial({ transparent: true }));
        line.raycast = () => undefined;
        mesh.add(line);
        return line;
      });
      this.govMeshes.push(mesh);
      this.govBorders.push(borders);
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
    for (const material of this.flowMaterials) {
      const colors = material.uniforms.uColors?.value as Color[] | undefined;
      colors?.forEach((color, i) => {
        const state = NODE_STATES[i];
        if (state !== undefined) color.set(palette.state[state]);
      });
      (material.uniforms.uGlow?.value as Color | undefined)?.set(palette.glow);
      (material.uniforms.uDimColor?.value as Color | undefined)?.set(palette.dimEdge);
    }
    this.paintInstances();
    this.updateGovGoals(true);
  }

  /* ------------------------------------------------------------- Data */
  setData(snapshot: GridSnapshot) {
    this.snapshot = snapshot;
    this.scene.remove(this.dynamic);
    disposeObject(this.dynamic);
    this.dynamic = new Group();
    this.scene.add(this.dynamic);
    this.layers = [];
    this.flowMaterials = [];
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
      const info: RegionInfo = { node, gov, center: shape.label, radius: shape.radiusKm, station: station ?? shape.label };
      this.regions.set(node.id, info);
      this.regionByGov.set(gov, info);
      this.govHeights[gov] = BASE_HEIGHT + LOAD_HEIGHT * Math.sqrt((node.totalLoadKw ?? 0) / maxLoad);
      for (const hoodId of node.childIds) {
        const hood = area(hoodId);
        const hub = hood === undefined ? undefined : nodeXZ(hood);
        if (hood === undefined || hub === undefined) continue;
        this.hoods.set(hood.id, { node: hood, gov, hub, radius: 0.08 });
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
    this.hoodOrder = [...this.hoods.keys()];
    this.houseOrder = [...this.houses.keys()];

    this.buildNational();
    this.buildRegional();
    this.buildStreets();
    this.paintInstances();
    this.updateGovGoals(true);
    this.updateSelection();
    if (this.focusId !== null) this.focusGov = this.govOf(this.focusId);
  }

  private topOf(gov: number): number {
    return this.govHeights[gov] ?? BASE_HEIGHT;
  }

  private addLayer(object: Object3D, level: Layer['level']) {
    this.dynamic.add(object);
    this.layers.push({ object, level, fade: 0 });
  }

  private flowMesh(geometries: BufferGeometry[], dashKm: number, level: Layer['level'], lines = false) {
    if (geometries.length === 0) return;
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (merged === null) return;
    const material = flowMaterial(dashKm);
    this.flowMaterials.push(material);
    const object = lines ? new LineSegments(merged, material) : new Mesh(merged, material);
    object.raycast = () => undefined;
    object.renderOrder = 2;
    this.addLayer(object, level);
  }

  /** National: substations and arcs between each substation and its two nearest neighbours. */
  private buildNational() {
    const regions = [...this.regions.values()];
    const station = new CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
    this.substations = new InstancedMesh(station, new MeshStandardMaterial({ roughness: 0.5, metalness: 0.1, emissiveIntensity: 0.35 }), Math.max(1, regions.length));
    this.substations.count = regions.length;
    regions.forEach((region, i) => {
      tmpMatrix.compose(tmpPos.set(region.station[0], this.topOf(region.gov), region.station[1]), tmpQuat.identity(), tmpScale.set(2.1, 4.2, 2.1));
      this.substations?.setMatrixAt(i, tmpMatrix);
    });
    this.substations.raycast = () => undefined;
    this.addLayer(this.substations, 'region+country');

    const seen = new Set<string>();
    const tubes: BufferGeometry[] = [];
    for (const a of regions) {
      const nearest = regions
        .filter((b) => b !== a)
        .map((b) => ({ b, d: Math.hypot(b.station[0] - a.station[0], b.station[1] - a.station[1]) }))
        .sort((p, q) => p.d - q.d)
        .slice(0, 2);
      for (const { b, d } of nearest) {
        const key = [a.node.id, b.node.id].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        const start = new Vector3(a.station[0], this.topOf(a.gov) + 4.2, a.station[1]);
        const end = new Vector3(b.station[0], this.topOf(b.gov) + 4.2, b.station[1]);
        const mid = start.clone().lerp(end, 0.5);
        mid.y += 6 + d * 0.22;
        const curve = new QuadraticBezierCurve3(start, mid, end);
        const worst = ALERT_STATES.has(a.node.state) ? a.node.state : ALERT_STATES.has(b.node.state) ? b.node.state : 'normal';
        tubes.push(tagFlow(new TubeGeometry(curve, 40, 0.55, 5, false), worst, -2, curve.getLength()));
      }
    }
    this.flowMesh(tubes, 26, 'country');

    // Regional incident beacons (on substations).
    const alerting = regions.filter((region) => ALERT_STATES.has(region.node.state));
    this.addBeacons(
      alerting.map((region) => ({ x: region.station[0], y: this.topOf(region.gov) + 4.2, z: region.station[1], state: region.node.state })),
      'country',
      7,
    );
  }

  /** Governorate: delegation hubs and feeders from the regional substation. */
  private buildRegional() {
    const hoods = this.hoodOrder.map((id) => this.hoods.get(id)).filter((hood): hood is HoodInfo => hood !== undefined);
    const disk = new CylinderGeometry(1, 1, 1, 36).translate(0, 0.5, 0);
    this.hoodDisks = new InstancedMesh(disk, new MeshStandardMaterial({ roughness: 0.55, metalness: 0.05, transparent: true }), Math.max(1, hoods.length));
    this.hoodDisks.count = hoods.length;
    hoods.forEach((hood, i) => {
      tmpMatrix.compose(tmpPos.set(hood.hub[0], this.topOf(hood.gov), hood.hub[1]), tmpQuat.identity(), tmpScale.set(1.25, 0.9, 1.25));
      this.hoodDisks?.setMatrixAt(i, tmpMatrix);
    });
    this.hoodDisks.computeBoundingSphere();
    this.addLayer(this.hoodDisks, 'region');

    const tubes: BufferGeometry[] = [];
    for (const hood of hoods) {
      const region = this.regionByGov.get(hood.gov);
      if (region === undefined) continue;
      const top = this.topOf(hood.gov);
      const start = new Vector3(region.station[0], top + 4.2, region.station[1]);
      const end = new Vector3(hood.hub[0], top + 0.9, hood.hub[1]);
      const d = start.distanceTo(end);
      const mid = start.clone().lerp(end, 0.5);
      mid.y += 1.5 + d * 0.18;
      const curve = new QuadraticBezierCurve3(start, mid, end);
      tubes.push(tagFlow(new TubeGeometry(curve, 32, 0.16, 5, false), hood.node.state, hood.gov, curve.getLength()));
    }
    this.flowMesh(tubes, 4, 'region');

    this.addBeacons(
      hoods.filter((hood) => ALERT_STATES.has(hood.node.state)).map((hood) => ({ x: hood.hub[0], y: this.topOf(hood.gov) + 0.9, z: hood.hub[1], state: hood.node.state })),
      'region',
      1.6,
    );
  }

  /** Street: blocks, houses, roofs, PV, high-load bands, drops, transformers, beacons. */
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
    const streetStart = new Map<string, { x: number; z: number; ax: number; az: number; y: number }>();
    let b = 0;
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
      const along = new Vector3(1, 0, 0).applyAxisAngle(UP, first.rotY);
      streetStart.set(blockId, { x: cx - (along.x * length) / 2, z: cz - (along.z * length) / 2, ax: along.x, az: along.z, y });
      b += 1;
    }
    this.streets.raycast = () => undefined;
    this.addLayer(this.streets, 'neighborhood');

    // Transformers at delegation hubs.
    const hoods = this.hoodOrder.map((id) => this.hoods.get(id)).filter((hood): hood is HoodInfo => hood !== undefined);
    this.transformers = new InstancedMesh(new CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.4, metalness: 0.3, emissiveIntensity: 0.4 }), Math.max(1, hoods.length));
    this.transformers.count = hoods.length;
    hoods.forEach((hood, i) => {
      tmpMatrix.compose(tmpPos.set(hood.hub[0], this.topOf(hood.gov), hood.hub[1]), tmpQuat.identity(), tmpScale.set(0.009, 0.022, 0.009));
      this.transformers?.setMatrixAt(i, tmpMatrix);
    });
    this.transformers.computeBoundingSphere();
    this.addLayer(this.transformers, 'neighborhood');

    // Service drops: hub → street start → along the street → house front.
    const drops: BufferGeometry[] = [];
    for (const house of houses) {
      const hood = house.node.parentId === null ? undefined : this.hoods.get(house.node.parentId);
      const street = streetStart.get(house.node.block?.blockId ?? house.node.id);
      if (hood === undefined || street === undefined) continue;
      const y = street.y + 0.004;
      const along = (house.lot[0] - street.x) * street.ax + (house.lot[1] - street.z) * street.az;
      const curb = new Vector3(street.x + street.ax * along, y, street.z + street.az * along);
      const points = [new Vector3(hood.hub[0], y + 0.018, hood.hub[1]), new Vector3(street.x, y, street.z), curb, new Vector3(house.lot[0], street.y + house.bodyH * 0.8, house.lot[1])];
      const curve = new CatmullRomCurve3(points, false, 'centripetal', 0.2);
      const sampled = curve.getSpacedPoints(24);
      const positions = new Float32Array((sampled.length - 1) * 6);
      const uvs = new Float32Array((sampled.length - 1) * 4);
      const total = curve.getLength();
      sampled.slice(1).forEach((point, i) => {
        const prev = sampled[i] ?? point;
        positions.set([prev.x, prev.y, prev.z, point.x, point.y, point.z], i * 6);
        uvs.set([i / (sampled.length - 1), 0, (i + 1) / (sampled.length - 1), 0], i * 4);
      });
      const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(positions, 3)).setAttribute('uv', new BufferAttribute(uvs, 2));
      drops.push(tagFlow(geometry, house.node.state, house.gov, total));
    }
    this.flowMesh(drops, 0.05, 'neighborhood', true);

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
    this.addLayer(rings, level);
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
    const regionStates = [...this.regions.values()].map((region) => region.node.state);
    paint(this.substations, regionStates, () => new Color(palette.glow));
    if (this.substations !== null) (this.substations.material as MeshStandardMaterial).emissive.set(palette.glow);
    const hoodStates = this.hoodOrder.map((id) => this.hoods.get(id)?.node.state ?? 'normal');
    paint(this.hoodDisks, hoodStates, stateColor);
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
    for (const group of [...this.beaconPins, ...this.beaconRings]) {
      const states = (group.mesh.userData as { states?: NodeState[] }).states ?? [];
      paint(group.mesh, states, stateColor);
    }
    for (const group of this.beaconPins) (group.mesh.material as MeshStandardMaterial).emissive.set(palette.glow).multiplyScalar(0.15);
  }

  /** Goal colours for each governorate (lerped every frame). */
  private updateGovGoals(snap = false) {
    const palette = this.palette;
    const land = new Color(palette.land);
    const edge = new Color(palette.landEdge);
    const dim = new Color(palette.dim);
    const dimEdge = new Color(palette.dimEdge);
    const glow = new Color(palette.glow);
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
        const street = this.level === 'neighborhood';
        top.lerp(tint, street ? 0 : state === 'normal' ? 0.14 : 0.42);
        side.lerp(tint, street ? 0.1 : state === 'normal' ? 0.2 : 0.45);
      }
      const filteredOut = region !== undefined && this.stateFilter !== null && !NODE_STATES.some((s) => this.stateFilter?.has(s) === true && region.node.stateCounts[s] > 0);
      const receded = (this.level !== 'country' && this.focusGov !== -1 && this.focusGov !== i) || filteredOut || region === undefined;
      if (receded) {
        top.lerp(dim, 0.78);
        side.lerp(dimEdge, 0.78);
      }
      if (i === this.hoverGov) {
        top.lerp(glow, 0.12);
        side.lerp(glow, 0.12);
      }
      goal.top.copy(top);
      goal.side.copy(side);
      goal.edge.copy(i === this.focusGov && this.level !== 'country' ? glow : receded ? dimEdge : edge);
      if (snap) {
        mesh.material[0]?.color.copy(top);
        mesh.material[1]?.color.copy(side);
        for (const line of this.govBorders[i] ?? []) line.material.color.copy(goal.edge);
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

  /** Re-reads `[data-node]` label elements rendered by React. */
  refreshLabels() {
    const layer = this.labelLayer;
    if (layer === null) {
      this.labels = [];
      return;
    }
    this.labels = Array.from(layer.querySelectorAll<HTMLElement>('[data-node]')).flatMap((el) => {
      const nodeId = el.dataset.node ?? '';
      const show = el.dataset.show as MapLevel | undefined;
      return show === undefined ? [] : [{ el, nodeId, show, gov: this.govOf(nodeId) }];
    });
  }

  getLevel(): MapLevel {
    return this.level;
  }

  zoomBy(factor: number) {
    this.flight = null;
    this.logD.goal += Math.log(factor);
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
    const report = this.areaOf(nodeId);
    const from: CameraPose = { x: this.tx.x, z: this.tz.x, logD: this.logD.x, az: this.az.x, polar: this.polar.x };
    // Keep the current heading; take the shortest turn back to it when far off.
    const to: CameraPose = { ...pose, az: from.az + Math.atan2(Math.sin(pose.az - from.az), Math.cos(pose.az - from.az)) };
    this.lastReport = report;
    this.userMoved = false;
    if (this.reducedMotion) {
      this.applyPose(to);
      return;
    }
    const lateral = Math.hypot(to.x - from.x, to.z - from.z);
    const span = Math.max(from.logD, to.logD);
    const bump = Math.max(0, Math.log((lateral * 1.6) / Math.exp(span) + 1e-6));
    const duration = MathUtils.clamp(0.85 + 0.12 * Math.abs(to.logD - from.logD) + 0.25 * bump, 0.85, 2.2) * 1000;
    this.flight = { from, to, bump, start: performance.now(), duration, report };
  }

  /* ------------------------------------------------------------- Helpers */
  private countryDistance(): number {
    const halfW = (COUNTRY_BOUNDS.maxX - COUNTRY_BOUNDS.minX) / 2;
    const halfH = (COUNTRY_BOUNDS.maxZ - COUNTRY_BOUNDS.minZ) / 2;
    return this.fitDistance(Math.max(halfH * 0.92, halfW / Math.max(0.3, this.camera.aspect))) * 1.28;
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
      const d = MathUtils.clamp(this.fitDistance(hood.radius + 0.03) * 0.62, 0.28, 3);
      // Centre between hub and its lots.
      const lots = [...this.houses.values()].filter((house) => house.node.parentId === nodeId);
      const cx = lots.length === 0 ? hood.hub[0] : (hood.hub[0] + lots.reduce((s, h) => s + h.lot[0], 0) / lots.length) / 2;
      const cz = lots.length === 0 ? hood.hub[1] : (hood.hub[1] + lots.reduce((s, h) => s + h.lot[1], 0) / lots.length) / 2;
      return { x: cx, z: cz, logD: Math.log(d), az: 0, polar: flatPolar('neighborhood') };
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
      const hit = this.pick(event.clientX - rect.left, event.clientY - rect.top);
      if (hit !== null) this.callbacks.onPick(hit);
    }
  };

  private readonly onPointerLeave = () => {
    this.pendingHover = null;
    this.clearHover();
  };

  private readonly onWheel = (event: WheelEvent) => {
    event.preventDefault();
    this.flight = null;
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * this.height : event.deltaY;
    const before = this.logD.goal;
    this.logD.goal = before + delta * 0.0016;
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
    this.clampGoals();
    this.markInput();
  };

  private groundPoint(x: number, y: number): Vector3 | null {
    this.raycaster.setFromCamera(new Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    const point = new Vector3();
    return this.raycaster.ray.intersectPlane(new Plane(UP, -this.ty.x), point);
  }

  /* ------------------------------------------------------------- Picking */
  private pick(x: number, y: number): SceneHit | null {
    this.raycaster.setFromCamera(new Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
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

  private clearHover() {
    if (this.hoverKey === null) return;
    this.hoverKey = null;
    this.hoverGov = -1;
    this.updateGovGoals();
    this.renderer.domElement.style.cursor = '';
    this.callbacks.onHover(null, 0, 0);
  }

  private processHover() {
    const pending = this.pendingHover;
    if (pending === null || this.pointers.size > 0) return;
    this.pendingHover = null;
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
  private animateBeacons(time: number) {
    const phase = this.reducedMotion ? 0.35 : (time % 1.8) / 1.8;
    for (const group of this.beaconRings) {
      const s = group.size * (2 + phase * 5);
      group.base.forEach((base, i) => {
        tmpMatrix.copy(base).multiply(new Matrix4().makeScale(s, s, s));
        group.mesh.setMatrixAt(i, tmpMatrix);
      });
      group.mesh.instanceMatrix.needsUpdate = true;
      group.material.opacity = 0.7 * (1 - phase) * ((this.layers.find((layer) => layer.object === group.mesh)?.fade ?? 1));
    }
    const bob = this.reducedMotion ? 0 : Math.sin(time * 3) * 0.25;
    for (const group of this.beaconPins) {
      group.base.forEach((base, i) => {
        tmpMatrix.copy(base).multiply(new Matrix4().makeTranslation(0, bob * group.size, 0)).multiply(new Matrix4().makeRotationY(time * 1.2)).multiply(new Matrix4().makeScale(group.size, group.size * 1.6, group.size));
        group.mesh.setMatrixAt(i, tmpMatrix);
      });
      group.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    if (!this.reducedMotion) this.time += dt;

    // Camera: flight or springs.
    const flight = this.flight;
    if (flight !== null) {
      const t = Math.min(1, (now - flight.start) / flight.duration);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.applyPose({
        x: MathUtils.lerp(flight.from.x, flight.to.x, e),
        z: MathUtils.lerp(flight.from.z, flight.to.z, e),
        logD: MathUtils.lerp(flight.from.logD, flight.to.logD, e) + flight.bump * Math.sin(Math.PI * e),
        az: MathUtils.lerp(flight.from.az, flight.to.az, e),
        polar: MathUtils.lerp(flight.from.polar, flight.to.polar, e),
      });
      if (t >= 1) this.flight = null;
    } else {
      for (const spring of [this.tx, this.tz, this.logD]) spring.step(dt, 9);
      this.az.step(dt, 10);
      this.polar.step(dt, 10);
    }
    // Orbit on the plateau the camera looks at; at street level, on the focused governorate
    // (homes sit on it even where a lot is close to a neighbouring, lower governorate).
    const shape = governorateAt(this.tx.x, this.tz.x);
    const ground = this.level === 'neighborhood' && this.focusGov !== -1 ? this.focusGov : shape === undefined ? -1 : GOVERNORATES.indexOf(shape);
    this.ty.goal = ground === -1 ? BASE_HEIGHT : this.topOf(ground);
    this.ty.step(dt, 6);

    const d = Math.exp(this.logD.x);
    const level = levelForDistance(d);
    if (level !== this.level) {
      this.level = level;
      if (!this.flat && flight === null) this.polar.goal = LEVEL_POLAR[level];
      this.updateGovGoals();
      this.updateSelection();
      this.callbacks.onLevel(level);
    }

    const sinP = Math.sin(this.polar.x);
    this.camera.position.set(this.tx.x + d * sinP * Math.sin(this.az.x), this.ty.x + d * Math.cos(this.polar.x), this.tz.x + d * sinP * Math.cos(this.az.x));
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
    const busy = flight !== null || this.pointers.size > 0 || this.tx.busy || this.tz.busy || this.logD.busy;
    if (!busy && this.userMoved && now - this.lastInput > 220) {
      this.userMoved = false;
      const focus = this.derivedFocus();
      if (focus !== null && focus !== this.lastReport) {
        this.lastReport = focus;
        this.callbacks.onSettle(focus);
      }
    }

    // Layer fades and governorate colours.
    const k = 1 - Math.exp(-dt * 10);
    for (const layer of this.layers) {
      const on = layer.level === level || (layer.level === 'region+country' && level !== 'neighborhood');
      layer.fade += ((on ? 1 : 0) - layer.fade) * (this.reducedMotion ? 1 : k);
      layer.object.visible = layer.fade > 0.02;
      const material = (layer.object as Partial<Mesh>).material;
      if (material instanceof ShaderMaterial) {
        const opacity = material.uniforms.uOpacity;
        if (opacity !== undefined) opacity.value = layer.fade;
      } else if (layer.object === this.hoodDisks && material instanceof MeshStandardMaterial) {
        material.opacity = 0.92 * layer.fade;
      }
    }
    for (const material of this.flowMaterials) {
      const uniform = material.uniforms.uTime;
      if (uniform !== undefined) uniform.value = this.time * 0.6;
    }
    this.govMeshes.forEach((mesh, i) => {
      const goal = this.govColor[i];
      const lift = this.govLift[i];
      if (goal === undefined || lift === undefined) return;
      mesh.material[0]?.color.lerp(goal.top, k);
      mesh.material[1]?.color.lerp(goal.side, k);
      for (const line of this.govBorders[i] ?? []) {
        line.material.color.lerp(goal.edge, k);
        line.material.opacity = i === this.focusGov && level !== 'country' ? 1 : 0.85;
      }
      lift.goal = i === this.hoverGov && level === 'country' ? 4 : 0;
      lift.step(dt, 12);
      mesh.position.y = lift.x;
    });
    this.animateBeacons(this.time);
    this.processHover();
    this.renderer.render(this.scene, this.camera);
    this.placeLabels();
  };

  /** Projects labels each frame; overlapping labels are hidden, alerting areas first. */
  private placeLabels() {
    if (this.labels.length === 0) return;
    const vector = new Vector3();
    const placed: { x: number; y: number; w: number; h: number; label: LabelEntry }[] = [];
    for (const label of this.labels) {
      const position = this.labelPosition(label.nodeId);
      const levelOk = label.show === this.level && (this.level !== 'region' || label.gov === this.focusGov);
      if (position === null || !levelOk) {
        if (label.el.style.visibility !== 'hidden') label.el.style.visibility = 'hidden';
        continue;
      }
      vector.copy(position).project(this.camera);
      if (vector.z >= 1 || Math.abs(vector.x) > 1.05 || Math.abs(vector.y) > 1.05) {
        label.el.style.visibility = 'hidden';
        continue;
      }
      placed.push({ x: ((vector.x + 1) / 2) * this.width, y: ((1 - vector.y) / 2) * this.height, w: label.el.offsetWidth, h: label.el.offsetHeight, label });
    }
    const priority = (nodeId: NodeId) => {
      const state = this.snapshot?.nodes[nodeId]?.state;
      return state !== undefined && ALERT_STATES.has(state) ? 0 : 1;
    };
    placed.sort((p, q) => priority(p.label.nodeId) - priority(q.label.nodeId));
    const shown: { l: number; t: number; r: number; b: number }[] = [];
    for (const item of placed) {
      const box = { l: item.x - item.w / 2 - 2, t: item.y - item.h - 2, r: item.x + item.w / 2 + 2, b: item.y + 2 };
      const overlaps = shown.some((other) => box.l < other.r && box.r > other.l && box.t < other.b && box.b > other.t);
      item.label.el.style.visibility = overlaps ? 'hidden' : 'visible';
      if (overlaps) continue;
      shown.push(box);
      item.label.el.style.transform = `translate3d(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  private labelPosition(nodeId: NodeId): Vector3 | null {
    const region = this.regions.get(nodeId);
    if (region !== undefined) return new Vector3(region.center[0], this.topOf(region.gov) + (this.govMeshes[region.gov]?.position.y ?? 0) + 1, region.center[1]);
    const hood = this.hoods.get(nodeId);
    if (hood !== undefined) return new Vector3(hood.hub[0], this.topOf(hood.gov) + 2.2, hood.hub[1]);
    return null;
  }
}
