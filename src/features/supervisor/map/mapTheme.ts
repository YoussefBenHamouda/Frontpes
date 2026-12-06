/**
 * Theme bridge for the WebGL map: MapLibre paints with plain colour strings,
 * so every colour is read at runtime from the CSS tokens in index.css
 * (`--st-*` node states and `--map-*` surfaces). Nothing is hardcoded here.
 */
import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';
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
  readonly sea: string;
  readonly land: string;
  readonly landEdge: string;
  readonly dim: string;
  readonly dimEdge: string;
  readonly glow: string;
  readonly house: string;
  readonly solar: string;
  readonly sky: string;
  readonly horizon: string;
  readonly fog: string;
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
    sea: token('--map-sea'),
    land: token('--map-land'),
    landEdge: token('--map-land-edge'),
    dim: token('--map-dim'),
    dimEdge: token('--map-dim-edge'),
    glow: token('--map-glow'),
    house: token('--map-house'),
    solar: token('--map-solar'),
    sky: token('--map-sky'),
    horizon: token('--map-horizon'),
    fog: token('--map-fog'),
  };
}

/** MapLibre `match` expression: node state property → token colour. */
export function stateColor(palette: MapPalette, fallback: string): ExpressionSpecification {
  const pairs = NODE_STATES.flatMap((state) => [state, palette.state[state]]);
  return ['match', ['get', 'state'], ...pairs, fallback] as unknown as ExpressionSpecification;
}

const BASEMAP_URL = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

/** Offline fallback: our own governorate outlines on the theme background. */
export function fallbackStyle(palette: MapPalette): StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': palette.sea } }],
  };
}

function isStyle(value: unknown): value is StyleSpecification {
  return typeof value === 'object' && value !== null && 'version' in value && 'layers' in value && 'sources' in value;
}

/** OpenFreeMap vector style (no API key); resolves to `null` when offline or slow. */
export async function loadBasemap(dark: boolean, timeoutMs = 4500): Promise<StyleSpecification | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(dark ? BASEMAP_URL.dark : BASEMAP_URL.light, { signal: controller.signal });
    if (!response.ok) return null;
    const json: unknown = await response.json();
    return isStyle(json) ? json : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
