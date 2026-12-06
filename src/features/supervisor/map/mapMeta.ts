/**
 * Light map metadata shared by the React HUD and the Three.js scene. Kept apart
 * from mapGeo.ts so the governorate geometry ships only in the lazy scene chunk.
 */
import type { TranslationKey } from '@/i18n/useT';

/** Semantic zoom levels of the map (houses are opened, not zoomed to as a level). */
export type MapLevel = 'country' | 'region' | 'neighborhood';
export const MAP_LEVELS: readonly MapLevel[] = ['country', 'region', 'neighborhood'];

/** Camera distance (km) thresholds between levels. */
export const LEVEL_REGION_BELOW_KM = 560;
export const LEVEL_STREET_BELOW_KM = 7;

export function levelForDistance(distanceKm: number): MapLevel {
  if (distanceKm < LEVEL_STREET_BELOW_KM) return 'neighborhood';
  if (distanceKm < LEVEL_REGION_BELOW_KM) return 'region';
  return 'country';
}

/** ISO 3166-2:TN code → display name key. */
export const GOVERNORATE_KEY_BY_ISO: Readonly<Record<string, TranslationKey>> = {
  'TN-11': 'gov.tunis',
  'TN-12': 'gov.ariana',
  'TN-13': 'gov.benArous',
  'TN-14': 'gov.manouba',
  'TN-21': 'gov.nabeul',
  'TN-22': 'gov.zaghouan',
  'TN-23': 'gov.bizerte',
  'TN-31': 'gov.beja',
  'TN-32': 'gov.jendouba',
  'TN-33': 'gov.kef',
  'TN-34': 'gov.siliana',
  'TN-41': 'gov.kairouan',
  'TN-42': 'gov.kasserine',
  'TN-43': 'gov.sidiBouzid',
  'TN-51': 'gov.sousse',
  'TN-52': 'gov.monastir',
  'TN-53': 'gov.mahdia',
  'TN-61': 'gov.sfax',
  'TN-71': 'gov.gafsa',
  'TN-72': 'gov.tozeur',
  'TN-73': 'gov.kebili',
  'TN-81': 'gov.gabes',
  'TN-82': 'gov.medenine',
  'TN-83': 'gov.tataouine',
};


/* ------------------------------------------------------------------------- */
/* Five-level drill-down ladder                                              */
/* ------------------------------------------------------------------------- */
import type { DispatchRegionId, NodeId } from '@/types';

export type TierLevel = 1 | 2 | 3 | 4 | 5;

/** Where the user is on the ladder: national → dispatch zone → governorate → delegation → sector. */
export interface TierState {
  readonly level: TierLevel;
  readonly dispatchId: DispatchRegionId | null;
  readonly governorateId: NodeId | null;
  readonly delegationId: NodeId | null;
  readonly sectorId: NodeId | null;
}

export const TIER_ROOT: TierState = { level: 1, dispatchId: null, governorateId: null, delegationId: null, sectorId: null };

/** One step up the ladder. */
export function tierParent(state: TierState): TierState {
  switch (state.level) {
    case 5:
      return { ...state, level: 4, sectorId: null };
    case 4:
      return { ...state, level: 3, delegationId: null, sectorId: null };
    case 3:
      return { ...state, level: 2, governorateId: null, delegationId: null, sectorId: null };
    default:
      return TIER_ROOT;
  }
}

export type TierTargetKind = 'dispatch' | 'governorate' | 'delegation' | 'sector' | 'building';
export interface TierTarget {
  readonly kind: TierTargetKind;
  readonly id: NodeId;
}
