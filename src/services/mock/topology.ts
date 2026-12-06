/**
 * Static demo topology: Tunisia > 24 governorates > 70 delegations or districts
 * > 560 houses, plus the three demo accounts. Place names are proper nouns
 * (not translated).
 *
 * The first 8 neighbourhoods and 64 houses (house_01–house_64) are the
 * original demo and keep exactly the same ids and generated values. Incidents,
 * scenarios and the client account depend on them. Everything after them is
 * generated deterministically from the governorate catalogue in regions.ts.
 */
import type {
  DemoUser,
  DemoUserId,
  HouseId,
  HouseLoadClass,
  MeterId,
  NodeId,
  RegionEnergyProfile,
  StreetBlockRef,
} from '@/types';
import { noise, noiseBetween, round } from './random';
import { GOVERNORATE_SEEDS, type LngLat } from './regions';

export type { LngLat } from './regions';

export const COUNTRY_ID: NodeId = 'tn';

export interface RegionDef {
  readonly id: NodeId;
  readonly name: string;
  readonly iso: string;
  readonly profile: RegionEnergyProfile;
  readonly substationName: string;
  /** Approximate substation site. */
  readonly substation: LngLat;
}

export interface NeighborhoodDef {
  readonly id: NodeId;
  readonly name: string;
  readonly regionId: NodeId;
  /** Approximate centre of the delegation or district. */
  readonly hub: LngLat;
  /** Illustrative MV feeder from the regional substation. */
  readonly feederId: string;
}

export interface HouseDef {
  readonly id: HouseId;
  /** 0-based position, used as a stable key for generated values. */
  readonly index: number;
  readonly meterId: MeterId;
  readonly neighborhoodId: NodeId;
  readonly regionId: NodeId;
  /** Relative size of the household's demand (0.7–2.0). */
  readonly demandScale: number;
  readonly isProsumer: boolean;
  readonly installedPvKwp: number | null;
  readonly loadClass: HouseLoadClass;
  /** Regional irradiance relative to Tunis (1.0); scales PV output. */
  readonly pvYieldFactor: number;
  /** Illustrative lot position inside its street block. */
  readonly lot: LngLat;
  readonly block: StreetBlockRef;
}

export const REGIONS: readonly RegionDef[] = GOVERNORATE_SEEDS.map((seed) => ({
  id: seed.id,
  name: seed.name,
  iso: seed.iso,
  profile: seed.profile,
  substationName: seed.substationName,
  substation: seed.substation,
}));

export const NEIGHBORHOODS: readonly NeighborhoodDef[] = (() => {
  // Legacy neighbourhoods keep positions 0–7. Any delegation added to an
  // original governorate later (Hammam Sousse) is appended after them.
  const legacyCount = 8;
  const flat = GOVERNORATE_SEEDS.flatMap((seed) =>
    seed.delegations.map((delegation, order) => ({
      id: delegation.id,
      name: delegation.name,
      regionId: seed.id,
      hub: delegation.hub,
      feederId: `${seed.iso.replace('TN-', 'F')}-${(order + 1).toString().padStart(2, '0')}`,
    })),
  );
  const legacyIds = new Set(['nb_riad_el_andalous', 'nb_ennasr', 'nb_ghazela', 'nb_el_manar', 'nb_la_marsa', 'nb_berges_du_lac', 'nb_sahloul', 'nb_khezama']);
  const legacy = flat.filter((n) => legacyIds.has(n.id));
  const rest = flat.filter((n) => !legacyIds.has(n.id));
  if (legacy.length !== legacyCount) throw new Error('Legacy neighbourhoods missing from the catalogue');
  return [...legacy, ...rest];
})();

export const HOUSES_PER_NEIGHBORHOOD = 8;
const LEGACY_HOUSE_COUNT = 64;

/* ------------------------------------------------------------------------- */
/* Street blocks (illustrative layout)                                       */
/* ------------------------------------------------------------------------- */

/** Lots per block: 2 slots on each side of a short street segment. */
const LOTS_PER_SIDE = 2;
const LOT_SPACING_M = 34;
const STREET_HALF_WIDTH_M = 16;
const BLOCK_GAP_M = 92;
const FIRST_BLOCK_OFFSET_M = 55;
const M_PER_DEG_LAT = 111_320;

function offset([lng, lat]: LngLat, eastM: number, northM: number): LngLat {
  return [
    round(lng + eastM / (M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180)), 6),
    round(lat + northM / M_PER_DEG_LAT, 6),
  ];
}

/** Street bearing of a neighbourhood, snapped to 5° (deterministic). */
function neighborhoodBearing(neighborhoodId: NodeId): number {
  return Math.round(noiseBetween(0, 180, 'street-bearing', neighborhoodId) / 5) * 5;
}

function placeLot(hood: NeighborhoodDef, offsetInHood: number): { lot: LngLat; block: StreetBlockRef } {
  const lotsPerBlock = LOTS_PER_SIDE * 2;
  const blockIndex = Math.floor(offsetInHood / lotsPerBlock);
  const inBlock = offsetInHood % lotsPerBlock;
  const side: 0 | 1 = inBlock < LOTS_PER_SIDE ? 0 : 1;
  const slot = inBlock % LOTS_PER_SIDE;
  const bearingDeg = neighborhoodBearing(hood.id);
  const rad = (bearingDeg * Math.PI) / 180;
  // Unit vectors: along the street (bearing) and across it (90° clockwise).
  const along = { e: Math.sin(rad), n: Math.cos(rad) };
  const across = { e: Math.cos(rad), n: -Math.sin(rad) };
  const streetOffset = FIRST_BLOCK_OFFSET_M + blockIndex * BLOCK_GAP_M;
  const alongM = (slot - (LOTS_PER_SIDE - 1) / 2) * LOT_SPACING_M;
  const acrossM = streetOffset + (side === 0 ? -STREET_HALF_WIDTH_M : STREET_HALF_WIDTH_M);
  const east = along.e * alongM + across.e * acrossM;
  const north = along.n * alongM + across.n * acrossM;
  return {
    lot: offset(hood.hub, east, north),
    block: { blockId: `${hood.id}_b${(blockIndex + 1).toString()}`, bearingDeg, side, slot },
  };
}

/* ------------------------------------------------------------------------- */
/* Houses                                                                    */
/* ------------------------------------------------------------------------- */

/** Legacy prosumer contracts (original 64 houses). */
const LEGACY_PROSUMER_INDEXES: ReadonlySet<number> = new Set([1, 6, 10, 15, 19, 26, 30, 35, 41, 46, 50, 55, 58, 62]);
const LEGACY_PV_SIZES_KWP: readonly number[] = [3, 4, 5, 6, 8];

interface ProfileMix {
  /** Demand scale of a standard household. */
  readonly standard: readonly [number, number];
  /** Demand scale of a high-load contract (shops, workshops, irrigation pumps, large homes). */
  readonly highLoad: readonly [number, number];
  /** Of 8 houses per delegation. */
  readonly highLoadCount: number;
  readonly prosumerCount: number;
  readonly pvSizesKwp: readonly number[];
}

const PROFILE_MIX: Readonly<Record<RegionEnergyProfile, ProfileMix>> = {
  urban_commercial: { standard: [0.8, 1.35], highLoad: [1.5, 1.95], highLoadCount: 2, prosumerCount: 2, pvSizesKwp: [3, 4, 5, 6] },
  industrial_port: { standard: [0.85, 1.3], highLoad: [1.55, 2.0], highLoadCount: 2, prosumerCount: 1, pvSizesKwp: [3, 4, 5] },
  solar_prosumer: { standard: [0.7, 1.15], highLoad: [1.4, 1.7], highLoadCount: 1, prosumerCount: 4, pvSizesKwp: [3, 4, 5, 6, 8, 10] },
  agri_residential: { standard: [0.7, 1.15], highLoad: [1.4, 1.8], highLoadCount: 1, prosumerCount: 2, pvSizesKwp: [3, 4, 5, 6] },
};

const SEED_BY_REGION = new Map(GOVERNORATE_SEEDS.map((seed) => [seed.id, seed]));

function pad2(value: number): string {
  return value.toString().padStart(2, '0');
}

function legacyHouse(hood: NeighborhoodDef, index: number, offsetInHood: number): HouseDef {
  const number = index + 1;
  const isProsumer = LEGACY_PROSUMER_INDEXES.has(index);
  const pvIndex = Math.floor(noise('pv-size', index) * LEGACY_PV_SIZES_KWP.length);
  const demandScale = round(noiseBetween(0.7, 1.4, 'demand-scale', index), 3);
  return {
    id: `house_${pad2(number)}`,
    index,
    meterId: `MTR-${(41000 + number).toString()}`,
    neighborhoodId: hood.id,
    regionId: hood.regionId,
    demandScale,
    isProsumer,
    installedPvKwp: isProsumer ? (LEGACY_PV_SIZES_KWP[pvIndex] ?? 5) : null,
    loadClass: isProsumer ? 'prosumer' : demandScale >= 1.3 ? 'high_load' : 'standard',
    pvYieldFactor: SEED_BY_REGION.get(hood.regionId)?.pvYieldFactor ?? 1,
    ...placeLot(hood, offsetInHood),
  };
}

function generatedHouses(hood: NeighborhoodDef, firstIndex: number): HouseDef[] {
  const seed = SEED_BY_REGION.get(hood.regionId);
  const profile = seed?.profile ?? 'agri_residential';
  const mix = PROFILE_MIX[profile];
  // Rank the 8 lots by a stable draw: the first ones get PV contracts, the next high-load contracts.
  const ranked = Array.from({ length: HOUSES_PER_NEIGHBORHOOD }, (_, offsetInHood) => offsetInHood).sort(
    (a, b) => noise('contract-rank', hood.id, a) - noise('contract-rank', hood.id, b),
  );
  const classOf = (offsetInHood: number): HouseLoadClass => {
    const rank = ranked.indexOf(offsetInHood);
    if (rank < mix.prosumerCount) return 'prosumer';
    if (rank < mix.prosumerCount + mix.highLoadCount) return 'high_load';
    return 'standard';
  };
  return Array.from({ length: HOUSES_PER_NEIGHBORHOOD }, (_, offsetInHood): HouseDef => {
    const index = firstIndex + offsetInHood;
    const number = index + 1;
    const loadClass = classOf(offsetInHood);
    const isProsumer = loadClass === 'prosumer';
    const [low, high] = loadClass === 'high_load' ? mix.highLoad : mix.standard;
    const pvIndex = Math.floor(noise('pv-size', index) * mix.pvSizesKwp.length);
    return {
      id: `house_${pad2(number)}`,
      index,
      meterId: `MTR-${(41000 + number).toString()}`,
      neighborhoodId: hood.id,
      regionId: hood.regionId,
      demandScale: round(noiseBetween(low, high, 'demand-scale', index), 3),
      isProsumer,
      installedPvKwp: isProsumer ? (mix.pvSizesKwp[pvIndex] ?? 5) : null,
      loadClass,
      pvYieldFactor: seed?.pvYieldFactor ?? 1,
      ...placeLot(hood, offsetInHood),
    };
  });
}

export const HOUSES: readonly HouseDef[] = NEIGHBORHOODS.flatMap((hood, nIndex) => {
  const firstIndex = nIndex * HOUSES_PER_NEIGHBORHOOD;
  if (firstIndex < LEGACY_HOUSE_COUNT) {
    return Array.from({ length: HOUSES_PER_NEIGHBORHOOD }, (_, offsetInHood) =>
      legacyHouse(hood, firstIndex + offsetInHood, offsetInHood),
    );
  }
  return generatedHouses(hood, firstIndex);
});

export const HOUSE_BY_ID: ReadonlyMap<HouseId, HouseDef> = new Map(HOUSES.map((house) => [house.id, house]));
export const HOUSE_BY_METER: ReadonlyMap<MeterId, HouseDef> = new Map(HOUSES.map((house) => [house.meterId, house]));
export const NEIGHBORHOOD_BY_ID: ReadonlyMap<NodeId, NeighborhoodDef> = new Map(NEIGHBORHOODS.map((n) => [n.id, n]));
export const REGION_BY_ID: ReadonlyMap<NodeId, RegionDef> = new Map(REGIONS.map((r) => [r.id, r]));

const HOUSES_BY_REGION: ReadonlyMap<NodeId, readonly HouseDef[]> = groupBy((house) => house.regionId);
const HOUSES_BY_NEIGHBORHOOD: ReadonlyMap<NodeId, readonly HouseDef[]> = groupBy((house) => house.neighborhoodId);

function groupBy(key: (house: HouseDef) => NodeId): ReadonlyMap<NodeId, readonly HouseDef[]> {
  const map = new Map<NodeId, HouseDef[]>();
  for (const house of HOUSES) {
    const k = key(house);
    const list = map.get(k);
    if (list === undefined) map.set(k, [house]);
    else list.push(house);
  }
  return map;
}

/** Diversified capacity per connected house on the feeding infrastructure (kW). */
export const CAPACITY_KW_PER_HOUSE = 2.0;

export const CLIENT_HOUSE_ID: HouseId = 'house_03';

export const DEMO_USERS: readonly DemoUser[] = [
  {
    id: 'user_client_youssef',
    role: 'client',
    fullName: 'Youssef Trabelsi',
    initials: 'YT',
    houseId: CLIENT_HOUSE_ID,
    regionId: 'rg_ariana',
  },
  {
    id: 'user_supervisor_amine',
    role: 'supervisor',
    fullName: 'Amine Ben Salem',
    initials: 'AB',
    houseId: null,
    regionId: null,
  },
  {
    id: 'user_admin_sarra',
    role: 'admin',
    fullName: 'Sarra Mansouri',
    initials: 'SM',
    houseId: null,
    regionId: null,
  },
];

export function findDemoUser(id: DemoUserId): DemoUser {
  const user = DEMO_USERS.find((candidate) => candidate.id === id);
  if (user === undefined) {
    throw new Error(`Unknown demo user ${id}`);
  }
  return user;
}

/** Houses below a node (country, region, neighborhood or house). */
export function housesUnder(nodeId: NodeId): readonly HouseDef[] {
  if (nodeId === COUNTRY_ID) return HOUSES;
  const inRegion = HOUSES_BY_REGION.get(nodeId);
  if (inRegion !== undefined) return inRegion;
  const inHood = HOUSES_BY_NEIGHBORHOOD.get(nodeId);
  if (inHood !== undefined) return inHood;
  const house = HOUSE_BY_ID.get(nodeId);
  return house === undefined ? [] : [house];
}

export function isKnownNode(nodeId: NodeId): boolean {
  return (
    nodeId === COUNTRY_ID || REGION_BY_ID.has(nodeId) || NEIGHBORHOOD_BY_ID.has(nodeId) || HOUSE_BY_ID.has(nodeId)
  );
}

/** Region that contains a node (the node itself for regions). */
export function regionOf(nodeId: NodeId): RegionDef | null {
  const region = REGION_BY_ID.get(nodeId);
  if (region !== undefined) return region;
  const neighborhood = NEIGHBORHOOD_BY_ID.get(nodeId);
  if (neighborhood !== undefined) return REGION_BY_ID.get(neighborhood.regionId) ?? null;
  const house = HOUSE_BY_ID.get(nodeId);
  if (house !== undefined) return REGION_BY_ID.get(house.regionId) ?? null;
  return null;
}
