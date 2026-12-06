/**
 * Theme bridge for the WebGL map: WebGL cannot read CSS, so every colour is
 * read at runtime from the tokens in index.css (`--st-*` node states and
 * `--map-*` surfaces) and re-read when the theme class changes. Nothing is
 * hardcoded here.
 */
import type { NodeState } from '@/types';
import { NODE_STATES } from '@/types';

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
  };
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
