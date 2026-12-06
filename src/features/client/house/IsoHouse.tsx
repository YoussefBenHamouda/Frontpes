/**
 * Reusable isometric house (single-storey, mono-pitch roof) drawn in SVG.
 *
 * One model, two presentations:
 * - `compact`  — closed house used on Client Home (optional dashed "potential" array).
 * - `cutaway`  — the technical room is opened (no roof, no front wall) so the
 *                inverter, battery and grid meter are readable. Used by Green Advisor.
 *
 * Fixed camera: the projection never rotates. Everything is token-coloured
 * (`--house-*`, `--flow-*` in index.css), so light/dark switch natively.
 * Components (roof, inverter, battery, house, grid) can be made interactive
 * through `onSelect`; flows are optional overlay paths with directional dashes.
 */
import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { PanelWattage } from '@/types';

export const HOUSE_COMPONENTS = ['roof', 'inverter', 'battery', 'house', 'grid'] as const;
export type HouseComponent = (typeof HOUSE_COMPONENTS)[number];

export const HOUSE_FLOWS = ['solarToHome', 'solarToBattery', 'solarToGrid', 'batteryToHome', 'gridToHome'] as const;
export type HouseFlow = (typeof HOUSE_FLOWS)[number];

/** Relative strength 0–1 per visible flow (controls stroke weight). */
export type FlowWeights = Partial<Readonly<Record<HouseFlow, number>>>;

/* ------------------------------------------------------------------ Geometry */
const S = 20; // px per metre
const A = S * 0.866;
const B = S * 0.5;
const CX = 225;
const CY = 104;

const LEN = 10; // u (metres)
const DEPTH = 7; // v
const CUT = 6.2; // u where the technical room starts
const Z_BACK = 3.4;
const Z_FRONT = 2.6;
const ROOF_T = 0.3;

interface P3 {
  readonly x: number;
  readonly y: number;
}

function p(u: number, v: number, z = 0): P3 {
  return { x: CX + (u - v) * A, y: CY + (u + v) * B - z * S };
}

function poly(...points: readonly (readonly [number, number, number])[]): string {
  return points
    .map(([u, v, z]) => {
      const q = p(u, v, z);
      return `${q.x.toFixed(1)},${q.y.toFixed(1)}`;
    })
    .join(' ');
}

function path(points: readonly (readonly [number, number, number])[]): string {
  return points
    .map(([u, v, z], index) => {
      const q = p(u, v, z);
      return `${index === 0 ? 'M' : 'L'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    })
    .join(' ');
}

/** Wall/eave height of the mono-pitch roof at depth v. */
function wallZ(v: number): number {
  return Z_BACK - ((Z_BACK - Z_FRONT) * v) / DEPTH;
}

/** Panels: 6 per row along u, up to 4 rows down the slope (24 modules). */
const PANELS_PER_ROW = 6;
export const MAX_ROOF_PANELS = 24;

/** Module length down the slope grows with the rating (bigger 550 W modules). */
const PANEL_LENGTH: Readonly<Record<PanelWattage, number>> = { 400: 1.5, 450: 1.58, 550: 1.68 };

function panelCells(count: number): readonly (readonly [number, number])[] {
  const cells: [number, number][] = [];
  for (let index = 0; index < Math.min(count, MAX_ROOF_PANELS); index += 1) cells.push([index % PANELS_PER_ROW, Math.floor(index / PANELS_PER_ROW)]);
  return cells;
}

/** Battery drawn as stacked 5 kWh modules (two columns of three). */
const BATTERY_MODULE_KWH = 5;

/* --------------------------------------------------------------------- Parts */
function Ground() {
  const z = 0;
  return (
    <g>
      <polygon className="house-ground-side" points={poly([-1.6, 8.6, z], [13.8, 8.6, z], [13.8, 8.6, -0.45], [-1.6, 8.6, -0.45])} />
      <polygon className="house-ground-side-dark" points={poly([13.8, -1.6, z], [13.8, 8.6, z], [13.8, 8.6, -0.45], [13.8, -1.6, -0.45])} />
      <polygon className="house-ground" points={poly([-1.6, -1.6, z], [13.8, -1.6, z], [13.8, 8.6, z], [-1.6, 8.6, z])} />
      {/* Path to the door. */}
      <polygon className="house-paving" points={poly([4.2, 7, 0], [5.4, 7, 0], [5.4, 8.6, 0], [4.2, 8.6, 0])} />
      {/* Soft contact shadow. */}
      <polygon className="house-contact" points={poly([-0.2, -0.2, 0], [LEN + 0.6, -0.2, 0], [LEN + 0.6, DEPTH + 0.5, 0], [-0.2, DEPTH + 0.5, 0])} />
    </g>
  );
}

function Tree({ u, v }: { readonly u: number; readonly v: number }) {
  const base = p(u, v, 0);
  const top = p(u, v, 2.1);
  return (
    <g>
      <ellipse className="house-contact" cx={base.x} cy={base.y} rx={14} ry={6} />
      <line className="house-trunk" x1={base.x} y1={base.y} x2={top.x} y2={top.y + 8} />
      <circle className="house-tree" cx={top.x} cy={top.y} r={13} />
      <circle className="house-tree-light" cx={top.x - 4} cy={top.y - 4} r={6} />
    </g>
  );
}

function Windows({ fromU, toU }: { readonly fromU: number; readonly toU: number }) {
  const v = DEPTH;
  const openings: readonly (readonly [number, number, number, number])[] = [
    [0.8, 3.4, 0.7, 2.1],
    [4.4, 5.3, 0, 2.15],
    [7.0, 9.2, 0.7, 2.1],
  ];
  return (
    <g>
      {openings
        .filter(([u0, u1]) => u0 >= fromU && u1 <= toU)
        .map(([u0, u1, z0, z1]) => (
          <g key={u0}>
            <polygon className={u0 === 4.4 ? 'house-door' : 'house-glass'} points={poly([u0, v, z0], [u1, v, z0], [u1, v, z1], [u0, v, z1])} />
            {u0 !== 4.4 && (
              <polygon className="house-glass-sheen" points={poly([u0 + 0.25, v, z1 - 0.1], [u0 + 0.85, v, z1 - 0.1], [u0 + 0.45, v, z0 + 0.1], [u0 + 0.15, v, z0 + 0.1])} />
            )}
          </g>
        ))}
    </g>
  );
}

function Roof({ toU, cut }: { readonly toU: number; readonly cut: boolean }) {
  const v0 = -0.4;
  const v1 = DEPTH + 0.5;
  const u0 = -0.4;
  const u1 = cut ? toU : toU + 0.4;
  const top = (v: number) => wallZ(v) + ROOF_T;
  return (
    <g>
      {/* Front fascia. */}
      <polygon className="house-roof-edge" points={poly([u0, v1, top(v1) - ROOF_T], [u1, v1, top(v1) - ROOF_T], [u1, v1, top(v1)], [u0, v1, top(v1)])} />
      {/* Right fascia (or section face when cut). */}
      <polygon
        className={cut ? 'house-section' : 'house-roof-side'}
        points={poly([u1, v0, top(v0) - ROOF_T], [u1, v1, top(v1) - ROOF_T], [u1, v1, top(v1)], [u1, v0, top(v0)])}
      />
      <polygon className="house-roof" points={poly([u0, v0, top(v0)], [u1, v0, top(v0)], [u1, v1, top(v1)], [u0, v1, top(v1)])} />
      <line className="house-roof-ridge" x1={p(u0, v0, top(v0)).x} y1={p(u0, v0, top(v0)).y} x2={p(u1, v0, top(v0)).x} y2={p(u1, v0, top(v0)).y} />
    </g>
  );
}

function Panels({ count, ghost, wattage }: { readonly count: number; readonly ghost: boolean; readonly wattage: PanelWattage }) {
  const cellU = 0.93;
  const cellV = PANEL_LENGTH[wattage];
  const startU = 0.35;
  const startV = 0.05;
  const lift = ROOF_T + 0.08;
  return (
    <g className={ghost ? 'house-panels-ghost' : 'house-panels'}>
      {panelCells(count).map(([col, row], index) => {
        const u0 = startU + col * cellU;
        const u1 = u0 + cellU - 0.12;
        const v0 = startV + row * cellV;
        const v1 = v0 + cellV - 0.12;
        const z = (v: number) => wallZ(v) + lift;
        return (
          <g key={`${col}-${row}`} className="house-panel" style={{ animationDelay: ghost ? undefined : `${((index % PANELS_PER_ROW) * 24).toString()}ms` }}>
            <polygon points={poly([u0, v0, z(v0)], [u1, v0, z(v0)], [u1, v1, z(v1)], [u0, v1, z(v1)])} />
            {!ghost && (
              <g className="house-panel-cells">
                <line x1={p((u0 + u1) / 2, v0, z(v0)).x} y1={p((u0 + u1) / 2, v0, z(v0)).y} x2={p((u0 + u1) / 2, v1, z(v1)).x} y2={p((u0 + u1) / 2, v1, z(v1)).y} />
                <line x1={p(u0, (v0 + v1) / 2, z((v0 + v1) / 2)).x} y1={p(u0, (v0 + v1) / 2, z((v0 + v1) / 2)).y} x2={p(u1, (v0 + v1) / 2, z((v0 + v1) / 2)).x} y2={p(u1, (v0 + v1) / 2, z((v0 + v1) / 2)).y} />
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

function GridPole() {
  const base = p(12.4, 0.4, 0);
  const top = p(12.4, 0.4, 5.0);
  const armL = p(11.9, 0.4, 4.6);
  const armR = p(12.9, 0.4, 4.6);
  const entry = p(LEN, 0.15, 3.0);
  const mid = { x: (top.x + entry.x) / 2, y: Math.max(top.y, entry.y) + 14 };
  return (
    <g>
      <ellipse className="house-contact" cx={base.x} cy={base.y} rx={7} ry={3} />
      <line className="house-pole" x1={base.x} y1={base.y} x2={top.x} y2={top.y} />
      <line className="house-pole" x1={armL.x} y1={armL.y} x2={armR.x} y2={armR.y} />
      <path className="house-cable" d={`M${armL.x.toFixed(1)} ${armL.y.toFixed(1)} Q${mid.x.toFixed(1)} ${mid.y.toFixed(1)} ${entry.x.toFixed(1)} ${entry.y.toFixed(1)}`} />
    </g>
  );
}

/** Technical room contents (cutaway only). */
function TechRoom({ batteryKwh }: { readonly batteryKwh: number }) {
  return (
    <g>
      {/* Floor slab with edge. */}
      <polygon className="house-section" points={poly([CUT, DEPTH, 0], [LEN, DEPTH, 0], [LEN, DEPTH, -0.25], [CUT, DEPTH, -0.25])} />
      <polygon className="house-section" points={poly([LEN, 0, 0], [LEN, DEPTH, 0], [LEN, DEPTH, -0.25], [LEN, 0, -0.25])} />
      <polygon className="house-floor" points={poly([CUT, 0, 0], [LEN, 0, 0], [LEN, DEPTH, 0], [CUT, DEPTH, 0])} />
      {/* Floor tiles. */}
      {[1, 2, 3, 4, 5, 6].map((v) => (
        <line key={v} className="house-floor-line" x1={p(CUT, v, 0).x} y1={p(CUT, v, 0).y} x2={p(LEN, v, 0).x} y2={p(LEN, v, 0).y} />
      ))}
      {/* Back wall, inner face. */}
      <polygon className="house-wall-inner" points={poly([CUT, 0, 0], [LEN, 0, 0], [LEN, 0, Z_BACK], [CUT, 0, Z_BACK])} />
      <polygon className="house-section" points={poly([CUT, 0, Z_BACK], [LEN, 0, Z_BACK], [LEN, -0.25, Z_BACK], [CUT, -0.25, Z_BACK])} />
      {/* Low cut of the right wall, to frame the room. */}
      <polygon className="house-section" points={poly([LEN, 0, 0], [LEN, DEPTH, 0], [LEN, DEPTH, 0.35], [LEN, 0, 0.35])} />
      {/* Partition = section through the living space wall, with a doorway. */}
      <polygon className="house-wall-shade" points={poly([CUT, 0, 0], [CUT, DEPTH, 0], [CUT, DEPTH, Z_FRONT], [CUT, 0, Z_BACK])} />
      <polygon className="house-doorway" points={poly([CUT, 4.2, 0], [CUT, 5.2, 0], [CUT, 5.2, 2.05], [CUT, 4.2, 2.05])} />
      <polygon className="house-section" points={poly([CUT, 0, Z_BACK], [CUT, DEPTH, Z_FRONT], [CUT + 0.22, DEPTH, Z_FRONT], [CUT + 0.22, 0, Z_BACK])} />
      <TechEquipment batteryKwh={batteryKwh} />
    </g>
  );
}

function Box({ u0, u1, v0, v1, z0, z1, className }: { readonly u0: number; readonly u1: number; readonly v0: number; readonly v1: number; readonly z0: number; readonly z1: number; readonly className: string }) {
  return (
    <g className={className}>
      <polygon className="house-box-front" points={poly([u0, v1, z0], [u1, v1, z0], [u1, v1, z1], [u0, v1, z1])} />
      <polygon className="house-box-side" points={poly([u1, v0, z0], [u1, v1, z0], [u1, v1, z1], [u1, v0, z1])} />
      <polygon className="house-box-top" points={poly([u0, v0, z1], [u1, v0, z1], [u1, v1, z1], [u0, v1, z1])} />
    </g>
  );
}

function BatteryStack({ kwh }: { readonly kwh: number }) {
  const modules = Math.ceil(kwh / BATTERY_MODULE_KWH);
  const levels: { col: number; row: number; fill: number }[] = [];
  for (let index = 0; index < modules; index += 1) {
    levels.push({ col: Math.floor(index / 3), row: index % 3, fill: Math.min(1, (kwh - index * BATTERY_MODULE_KWH) / BATTERY_MODULE_KWH) });
  }
  // Back column first, bottom up, so nearer modules overlap correctly.
  return (
    <g className="house-battery-in">
      {levels.map(({ col, row, fill }) => {
        const v0 = col * 0.82;
        const v1 = v0 + 0.75;
        const z0 = row * 0.62;
        const z1 = z0 + 0.56;
        const top = z0 + 0.1 + (z1 - z0 - 0.2) * fill;
        return (
          <g key={`${col}-${row}`}>
            <Box u0={8.2} u1={8.85} v0={v0} v1={v1} z0={z0} z1={z1} className="house-equip house-battery" />
            <polygon className="house-battery-level" points={poly([8.3, v1, z0 + 0.1], [8.75, v1, z0 + 0.1], [8.75, v1, top], [8.3, v1, top])} />
          </g>
        );
      })}
    </g>
  );
}

function TechEquipment({ batteryKwh }: { readonly batteryKwh: number }) {
  return (
    <g>
      {/* Inverter on the back wall. */}
      <Box u0={6.8} u1={7.9} v0={0} v1={0.32} z0={1.35} z1={2.45} className="house-equip" />
      <circle className="house-led" cx={p(7.35, 0.32, 2.2).x} cy={p(7.35, 0.32, 2.2).y} r={1.8} />
      {/* Grid meter / consumer unit. */}
      <Box u0={9.0} u1={9.65} v0={0} v1={0.22} z0={1.5} z1={2.3} className="house-equip house-meter" />
      {/* Wall battery. */}
      {batteryKwh > 0 ? (
        <BatteryStack kwh={batteryKwh} />
      ) : (
        <polygon className="house-slot" points={poly([8.2, 0.75, 0], [8.85, 0.75, 0], [8.85, 0.75, 1.75], [8.2, 0.75, 1.75])} />
      )}
      {/* Conduits. */}
      <path className="house-conduit" d={path([[7.35, 0.05, 2.45], [7.35, 0.05, Z_BACK]])} />
      <path className="house-conduit" d={path([[7.9, 0.05, 1.9], [9.0, 0.05, 1.9]])} />
      <path className="house-conduit" d={path([[9.32, 0.05, 2.3], [9.32, 0.05, 3.0], [LEN, 0.05, 3.0]])} />
    </g>
  );
}

/* ------------------------------------------------------------------- Flows */
type Route = readonly (readonly [number, number, number])[];

const ROUTES: Readonly<Record<HouseFlow, Route>> = {
  solarToHome: [[3.2, 2.6, wallZ(2.6) + 0.45], [5.9, 2.4, wallZ(2.4) + 0.45], [6.6, 0.3, 2.9], [7.0, 0.35, 2.45], [6.5, 0.6, 1.4], [CUT, 3.2, 1.2], [4.6, 3.6, 1.2]],
  solarToBattery: [[3.2, 3.6, wallZ(3.6) + 0.45], [5.9, 3.4, wallZ(3.4) + 0.45], [7.6, 0.35, 2.9], [7.6, 0.4, 1.35], [8.5, 0.8, 1.75]],
  solarToGrid: [[2.4, 1.2, wallZ(1.2) + 0.45], [5.9, 1.1, wallZ(1.1) + 0.45], [7.35, 0.2, Z_BACK], [9.32, 0.25, 3.0], [LEN, 0.2, 3.0], [11.9, 0.4, 4.6]],
  batteryToHome: [[8.5, 0.8, 1.0], [7.5, 1.6, 0.6], [CUT, 3.8, 0.6], [4.6, 4.2, 0.6]],
  gridToHome: [[11.9, 0.4, 4.6], [LEN, 0.2, 3.0], [9.32, 0.3, 2.3], [8.0, 1.6, 1.0], [CUT, 4.6, 1.0], [4.6, 4.8, 1.0]],
};

/** Closed (compact) house: the grid feed runs down the visible gable wall to the meter instead of through the open technical room. */
const COMPACT_ROUTES: Partial<Readonly<Record<HouseFlow, Route>>> = {
  gridToHome: [[11.9, 0.4, 4.6], [LEN + 0.05, 0.5, 2.95], [LEN + 0.05, 1.6, 1.9], [LEN + 0.05, 3.4, 1.4]],
};

function Flows({ weights, compact }: { readonly weights: FlowWeights; readonly compact: boolean }) {
  return (
    <g className="house-flows">
      {HOUSE_FLOWS.map((flow) => {
        const weight = weights[flow];
        if (weight === undefined || weight <= 0) return null;
        const d = path((compact ? COMPACT_ROUTES[flow] : undefined) ?? ROUTES[flow]);
        const width = 1.5 + Math.min(1, weight) * 3.5;
        return (
          <g key={flow} data-flow={flow}>
            <path className="house-flow-track" d={d} style={{ strokeWidth: width + 3 }} />
            <path className="house-flow" d={d} style={{ strokeWidth: width }} />
          </g>
        );
      })}
    </g>
  );
}

/* ---------------------------------------------------------------- Hotspots */
interface HotspotProps {
  readonly id: HouseComponent;
  readonly label: string;
  readonly selected: boolean;
  readonly onSelect: ((id: HouseComponent) => void) | undefined;
  readonly children: ReactNode;
}

function Hotspot({ id, label, selected, onSelect, children }: HotspotProps) {
  if (onSelect === undefined) return <g>{children}</g>;
  const onKey = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(id);
    }
  };
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={selected}
      data-hotspot={id}
      className={cn('house-hotspot', selected && 'is-selected')}
      onClick={() => onSelect(id)}
      onKeyDown={onKey}
    >
      {children}
    </g>
  );
}

/** Invisible hit areas (generous, so the small parts are easy to target). */
const HIT: Readonly<Record<HouseComponent, string>> = {
  roof: poly([-0.4, -0.4, wallZ(-0.4) + 0.4], [CUT, -0.4, wallZ(-0.4) + 0.4], [CUT, 7.5, wallZ(7.5) + 0.4], [-0.4, 7.5, wallZ(7.5) + 0.4]),
  house: poly([0, DEPTH, 0], [CUT, DEPTH, 0], [CUT, DEPTH, Z_FRONT], [0, DEPTH, Z_FRONT]),
  inverter: poly([6.6, 0.4, 1.1], [8.1, 0.4, 1.1], [8.1, 0.4, 2.7], [6.6, 0.4, 2.7]),
  battery: poly([8.0, 0.9, -0.1], [9.0, 0.9, -0.1], [9.0, 0.9, 2.0], [8.0, 0.9, 2.0]),
  grid: poly([9.0, 0.4, 1.2], [13.2, 0.4, 1.2], [13.2, 0.4, 5.4], [9.0, 0.4, 5.4]),
};

/* -------------------------------------------------------------------- House */
export interface IsoHouseProps {
  readonly variant: 'compact' | 'cutaway';
  /** Panels on the roof (0 = none, at most MAX_ROOF_PANELS drawn). */
  readonly panels?: number;
  readonly panelWattage?: PanelWattage;
  /** Dashed outline of a potential array, shown when there are no panels. */
  readonly ghostPanels?: number;
  /** Battery capacity in kWh (0 = none); drawn as 5 kWh modules. */
  readonly batteryKwh?: number;
  readonly flows?: FlowWeights;
  readonly paused?: boolean;
  readonly selected?: HouseComponent | null;
  readonly onSelect?: (id: HouseComponent) => void;
  readonly labels?: Readonly<Record<HouseComponent, string>>;
  readonly title: string;
  readonly className?: string;
}

export function IsoHouse({
  variant,
  panels = 0,
  panelWattage = 400,
  ghostPanels = 0,
  batteryKwh = 0,
  flows,
  paused = false,
  selected = null,
  onSelect,
  labels,
  title,
  className,
}: IsoHouseProps) {
  const cutaway = variant === 'cutaway';
  const bodyEnd = cutaway ? CUT : LEN;
  const interactive = onSelect !== undefined && labels !== undefined;
  const hotspot = (id: HouseComponent, children: ReactNode) => (
    <Hotspot id={id} label={labels?.[id] ?? id} selected={selected === id} onSelect={interactive ? onSelect : undefined}>
      {children}
    </Hotspot>
  );

  return (
    <svg
      viewBox="0 0 520 352"
      className={cn('iso-house', paused && 'is-paused', interactive && 'is-interactive', className)}
      role={interactive ? 'group' : 'img'}
      aria-label={title}
      data-selected={selected ?? undefined}
    >
      <Ground />
      <Tree u={-0.8} v={7.6} />
      {hotspot(
        'grid',
        <g>
          <GridPole />
          {cutaway && <polygon className="house-hit" points={HIT.grid} />}
        </g>,
      )}

      {/* Main body (living space). */}
      {hotspot(
        'house',
        <g>
          {!cutaway && <polygon className="house-wall-shade" points={poly([LEN, 0, 0], [LEN, DEPTH, 0], [LEN, DEPTH, Z_FRONT], [LEN, 0, Z_BACK])} />}
          <polygon className="house-wall" points={poly([0, DEPTH, 0], [bodyEnd, DEPTH, 0], [bodyEnd, DEPTH, Z_FRONT], [0, DEPTH, Z_FRONT])} />
          <polygon className="house-plinth" points={poly([0, DEPTH, 0], [bodyEnd, DEPTH, 0], [bodyEnd, DEPTH, 0.18], [0, DEPTH, 0.18])} />
          <Windows fromU={0} toU={bodyEnd} />
          {cutaway && <polygon className="house-hit" points={HIT.house} />}
        </g>,
      )}

      {cutaway && (
        <g>
          <TechRoom batteryKwh={batteryKwh} />
          {hotspot('inverter', <polygon className="house-hit" points={HIT.inverter} />)}
          {hotspot('battery', <polygon className="house-hit" points={HIT.battery} />)}
        </g>
      )}

      {hotspot(
        'roof',
        <g>
          <Roof toU={bodyEnd} cut={cutaway} />
          {ghostPanels > 0 && panels === 0 && <Panels count={ghostPanels} ghost wattage={panelWattage} />}
          {panels > 0 && <Panels count={panels} ghost={false} wattage={panelWattage} />}
          {cutaway && <polygon className="house-hit" points={HIT.roof} />}
        </g>,
      )}

      {flows !== undefined && <Flows weights={flows} compact={!cutaway} />}
    </svg>
  );
}
