/**
 * Deterministic pseudo-randomness for mock data.
 * The same inputs always produce the same outputs, across reloads and devices.
 */

export const DEMO_SEED = 20_261_204;

/** 32-bit FNV-1a hash of a string. */
export function hashString(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Mulberry32 generator: returns floats in [0, 1). */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Stable value in [0, 1) for a set of keys (no generator state needed). */
export function noise(...keys: readonly (string | number)[]): number {
  return createRng(hashString(`${DEMO_SEED}|${keys.join('|')}`))();
}

/** Stable value in [min, max). */
export function noiseBetween(min: number, max: number, ...keys: readonly (string | number)[]): number {
  return min + (max - min) * noise(...keys);
}

export function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
