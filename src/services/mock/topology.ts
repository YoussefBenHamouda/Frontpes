/**
 * Static demo topology: Tunisia > 3 governorates > 8 neighborhoods > 64 houses,
 * plus the three demo accounts. Place names are proper nouns (not translated).
 */
import type { DemoUser, DemoUserId, HouseId, MeterId, NodeId } from '@/types';
import { noise, noiseBetween, round } from './random';

export const COUNTRY_ID: NodeId = 'tn';

export interface RegionDef {
  readonly id: NodeId;
  readonly name: string;
}

export interface NeighborhoodDef {
  readonly id: NodeId;
  readonly name: string;
  readonly regionId: NodeId;
}

export interface HouseDef {
  readonly id: HouseId;
  /** 0-based position, used as a stable key for generated values. */
  readonly index: number;
  readonly meterId: MeterId;
  readonly neighborhoodId: NodeId;
  readonly regionId: NodeId;
  /** Relative size of the household's demand (0.7–1.4). */
  readonly demandScale: number;
  readonly isProsumer: boolean;
  readonly installedPvKwp: number | null;
}

export const REGIONS: readonly RegionDef[] = [
  { id: 'rg_ariana', name: 'Ariana' },
  { id: 'rg_tunis', name: 'Tunis' },
  { id: 'rg_sousse', name: 'Sousse' },
];

export const NEIGHBORHOODS: readonly NeighborhoodDef[] = [
  { id: 'nb_riad_el_andalous', name: 'Riad El Andalous', regionId: 'rg_ariana' },
  { id: 'nb_ennasr', name: 'Ennasr', regionId: 'rg_ariana' },
  { id: 'nb_ghazela', name: 'Ghazela', regionId: 'rg_ariana' },
  { id: 'nb_el_manar', name: 'El Manar', regionId: 'rg_tunis' },
  { id: 'nb_la_marsa', name: 'La Marsa', regionId: 'rg_tunis' },
  { id: 'nb_berges_du_lac', name: 'Les Berges du Lac', regionId: 'rg_tunis' },
  { id: 'nb_sahloul', name: 'Sahloul', regionId: 'rg_sousse' },
  { id: 'nb_khezama', name: 'Khezama', regionId: 'rg_sousse' },
];

export const HOUSES_PER_NEIGHBORHOOD = 8;

/** Houses with a registered PV installation (prosumer contracts). */
const PROSUMER_INDEXES: ReadonlySet<number> = new Set([1, 6, 10, 15, 19, 26, 30, 35, 41, 46, 50, 55, 58, 62]);
const PV_SIZES_KWP: readonly number[] = [3, 4, 5, 6, 8];

function pad2(value: number): string {
  return value.toString().padStart(2, '0');
}

export const HOUSES: readonly HouseDef[] = NEIGHBORHOODS.flatMap((neighborhood, nIndex) =>
  Array.from({ length: HOUSES_PER_NEIGHBORHOOD }, (_, offset): HouseDef => {
    const index = nIndex * HOUSES_PER_NEIGHBORHOOD + offset;
    const number = index + 1;
    const isProsumer = PROSUMER_INDEXES.has(index);
    const pvIndex = Math.floor(noise('pv-size', index) * PV_SIZES_KWP.length);
    return {
      id: `house_${pad2(number)}`,
      index,
      meterId: `MTR-${(41000 + number).toString()}`,
      neighborhoodId: neighborhood.id,
      regionId: neighborhood.regionId,
      demandScale: round(noiseBetween(0.7, 1.4, 'demand-scale', index), 3),
      isProsumer,
      installedPvKwp: isProsumer ? (PV_SIZES_KWP[pvIndex] ?? 5) : null,
    };
  }),
);

export const HOUSE_BY_ID: ReadonlyMap<HouseId, HouseDef> = new Map(HOUSES.map((house) => [house.id, house]));
export const HOUSE_BY_METER: ReadonlyMap<MeterId, HouseDef> = new Map(HOUSES.map((house) => [house.meterId, house]));
export const NEIGHBORHOOD_BY_ID: ReadonlyMap<NodeId, NeighborhoodDef> = new Map(NEIGHBORHOODS.map((n) => [n.id, n]));
export const REGION_BY_ID: ReadonlyMap<NodeId, RegionDef> = new Map(REGIONS.map((r) => [r.id, r]));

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
  if (REGION_BY_ID.has(nodeId)) return HOUSES.filter((house) => house.regionId === nodeId);
  if (NEIGHBORHOOD_BY_ID.has(nodeId)) return HOUSES.filter((house) => house.neighborhoodId === nodeId);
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
