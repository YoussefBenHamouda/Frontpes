/**
 * Theme bridge for the WebGL map: WebGL cannot read CSS, so every colour is
 * read at runtime from the tokens in index.css (`--st-*` node states and
 * `--map-*` surfaces) and re-read when the theme class changes. Nothing is
 * hardcoded here.
 */
import type { NodeState, TierStatus } from '@/types';
import { NODE_STATES, TIER_STATUSES } from '@/types';

const STATE_TOKEN: Readonly<Record<NodeState, string>> = {
  normal: 'normal',
  ai_anomaly: 'anomaly',
  confirmed_fault: 'fault',
  power_off: 'off',
  under_investigation: 'dispatched',
  prosumer_exporting: 'prosumer',
};

export interface MapPalette {
  readonly dark: boolean;
  /** Body colour per state (prosumer uses its forest stroke: mint is for badge fills only). */
  readonly state: Readonly<Record<NodeState, string>>;
  /** Territory surface colour per operational status (red / amber / green + legacy / unconnected). */
  readonly tier: Readonly<Record<TierStatus, string>>;
  readonly land: string;
  readonly landEdge: string;
  readonly dim: string;
  readonly dimEdge: string;
  readonly plinth: string;
  readonly glow: string;
  readonly house: string;
  readonly solar: string;
  readonly highLoad: string;
  readonly street: string;
  readonly shadow: string;
  readonly fog: string;
  /** Grid connectivity of a delegation, sector or lot. */
  readonly connAmi: string;
  readonly connLegacy: string;
  readonly connOff: string;
  /** Mediterranean / plinth surround. */
  readonly sea: string;
  /** Tonal accent per STEG dispatch region (order of DISPATCH_REGION_IDS). */
  readonly regions: readonly string[];
  /** Level 5 street diorama materials. */
  readonly street5: {
    readonly asphalt: string;
    readonly sidewalk: string;
    readonly curb: string;
    readonly marking: string;
    readonly groundUrban: string;
    readonly groundGarden: string;
    readonly groundField: string;
    readonly groundSand: string;
    readonly wallUrban: string;
    readonly wallWhite: string;
    readonly wallEarth: string;
    readonly wallOchre: string;
    readonly wallLegacy: string;
    readonly wallOff: string;
    readonly accentBlue: string;
    readonly roofSlate: string;
    readonly tree: string;
    readonly palm: string;
  };
}

export function readMapPalette(): MapPalette {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string) => styles.getPropertyValue(name).trim() || 'gray';
  const state = Object.fromEntries(
    NODE_STATES.map((value) => [value, token(value === 'prosumer_exporting' ? `--st-${STATE_TOKEN[value]}-stroke` : `--st-${STATE_TOKEN[value]}-fill`)]),
  ) as Record<NodeState, string>;
  return {
    dark: document.documentElement.classList.contains('dark'),
    state,
    tier: Object.fromEntries(TIER_STATUSES.map((status) => [status, token(`--map-tier-${status}`)])) as Record<TierStatus, string>,
    land: token('--map-land'),
    landEdge: token('--map-land-edge'),
    dim: token('--map-dim'),
    dimEdge: token('--map-dim-edge'),
    plinth: token('--map-plinth'),
    glow: token('--map-glow'),
    house: token('--map-house'),
    solar: token('--map-solar'),
    highLoad: token('--map-highload'),
    street: token('--map-street'),
    shadow: token('--map-shadow'),
    fog: token('--map-fog'),
    connAmi: token('--map-conn-ami'),
    connLegacy: token('--map-conn-legacy'),
    connOff: token('--map-conn-off'),
    sea: token('--map-sea'),
    regions: [1, 2, 3, 4, 5, 6, 7].map((i) => token(`--map-region-${i}`)),
    street5: {
      asphalt: token('--map-asphalt'),
      sidewalk: token('--map-sidewalk'),
      curb: token('--map-curb'),
      marking: token('--map-marking'),
      groundUrban: token('--map-ground-urban'),
      groundGarden: token('--map-ground-garden'),
      groundField: token('--map-ground-field'),
      groundSand: token('--map-ground-sand'),
      wallUrban: token('--map-wall-urban'),
      wallWhite: token('--map-wall-white'),
      wallEarth: token('--map-wall-earth'),
      wallOchre: token('--map-wall-ochre'),
      wallLegacy: token('--map-wall-legacy'),
      wallOff: token('--map-wall-off'),
      accentBlue: token('--map-accent-blue'),
      roofSlate: token('--map-roof-slate'),
      tree: token('--map-tree'),
      palm: token('--map-palm'),
    },
  };
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
