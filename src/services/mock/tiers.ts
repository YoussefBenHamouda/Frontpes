/**
 * Tiered grid hierarchy for the 3D map drill-down (all 24 governorates).
 * ---------------------------------------------------------------------------
 * National overview → dispatch region → governorate → delegation → sector →
 * street view. Every value is deterministic (seeded by id) and simulated:
 * nothing here is STEG asset data. Delegation names are real places; their
 * positions (when no catalogue hub exists), the sector names and the street
 * layouts are illustrative and say so in the UI.
 *
 * The functions are pure and synchronous; mockAdapter wraps them in the async
 * IDataService methods, so a real backend can replace each call 1:1.
 */
import type {
  BuildingKind,
  Incident,
  ConnectivityStatus,
  CrossBorderTie,
  DelegationDetail,
  DelegationTierSummary,
  DispatchRegionId,
  DispatchRegionSummary,
  DistributionKv,
  GovernorateArchetype,
  MeterPointLocation,
  GovernorateDetail,
  GovernorateTierSummary,
  NationalOverview,
  NodeGeo,
  NodeId,
  NodeState,
  PolarAnchor,
  PosteMtBt,
  PosteSource,
  RegionDetail,
  SectorStreetView,
  SectorSummary,
  StreetBuilding,
  StreetLot,
  StreetSegment,
  TierCounts,
  TierMetrics,
  TierStatus,
  TierStatusCounts,
  TransmissionKv,
  TransmissionLink,
} from '@/types';
import { DISPATCH_REGION_IDS, NODE_STATE_SEVERITY } from '@/types';
import { incidentNodeState, isActiveIncident } from '@/lib/incidents';
import { ALERT_SHARE, OVERLOAD_PCT, STRESS_PCT, rollUpTierStatus } from '@/lib/tierStatus';
import { noise, noiseBetween, round } from './random';
import { GOVERNORATE_SEEDS, type GovernorateSeed } from './regions';
import { HOUSE_BY_ID, housesUnder } from './topology';

/* ------------------------------------------------------------------------- */
/* Catalogue                                                                 */
/* ------------------------------------------------------------------------- */

const ARCHETYPE_BY_ID: Readonly<Record<NodeId, GovernorateArchetype>> = {
  rg_tunis: 'urban_dense',
  rg_ariana: 'urban_dense',
  rg_ben_arous: 'urban_dense',
  rg_sfax: 'urban_dense',
  rg_sousse: 'urban_dense',
  rg_nabeul: 'coastal_suburban',
  rg_monastir: 'coastal_suburban',
  rg_mahdia: 'coastal_suburban',
  rg_bizerte: 'coastal_suburban',
  rg_medenine: 'coastal_suburban',
  rg_kairouan: 'interior_rural',
  rg_kasserine: 'interior_rural',
  rg_beja: 'interior_rural',
  rg_jendouba: 'interior_rural',
  rg_kef: 'interior_rural',
  rg_siliana: 'interior_rural',
  rg_sidi_bouzid: 'interior_rural',
  rg_zaghouan: 'interior_rural',
  rg_manouba: 'interior_rural',
  rg_tozeur: 'saharan_oasis',
  rg_kebili: 'saharan_oasis',
  rg_tataouine: 'saharan_oasis',
  rg_gabes: 'saharan_oasis',
  rg_gafsa: 'saharan_oasis',
};

const DISPATCH_BY_ID: Readonly<Record<NodeId, DispatchRegionId>> = {
  rg_tunis: 'grand_tunis',
  rg_ariana: 'grand_tunis',
  rg_ben_arous: 'grand_tunis',
  rg_manouba: 'grand_tunis',
  rg_nabeul: 'nord_est',
  rg_zaghouan: 'nord_est',
  rg_bizerte: 'nord_est',
  rg_beja: 'nord_ouest',
  rg_jendouba: 'nord_ouest',
  rg_kef: 'nord_ouest',
  rg_siliana: 'nord_ouest',
  rg_sousse: 'centre_est',
  rg_monastir: 'centre_est',
  rg_mahdia: 'centre_est',
  rg_sfax: 'centre_est',
  rg_kairouan: 'centre_ouest',
  rg_kasserine: 'centre_ouest',
  rg_sidi_bouzid: 'centre_ouest',
  rg_gabes: 'sud_est',
  rg_medenine: 'sud_est',
  rg_tataouine: 'sud_est',
  rg_gafsa: 'sud_ouest',
  rg_tozeur: 'sud_ouest',
  rg_kebili: 'sud_ouest',
};

/** Real delegations appended to the 2–3 already in regions.ts so every governorate has 4–8. */
const EXTRA_DELEGATIONS: Readonly<Record<NodeId, readonly string[]>> = {
  rg_ariana: ['La Soukra', 'Raoued', 'Ariana Ville', 'Mnihla', 'Sidi Thabet'],
  rg_tunis: ['Carthage', 'Le Bardo', 'La Goulette', 'Médina', 'El Omrane'],
  rg_ben_arous: ['Radès', 'Mégrine', 'Fouchana', 'Bou Mhel el-Bassatine'],
  rg_manouba: ['Tebourba', 'Borj El Amri'],
  rg_sousse: ['Msaken', 'Akouda', 'Kalâa Kebira', 'Sousse Médina'],
  rg_sfax: ['Sfax Ville', 'Sfax Sud', 'Agareb', 'Jebiniana'],
  rg_nabeul: ['Kélibia', 'Korba', 'Menzel Temime'],
  rg_monastir: ['Monastir Ville', 'Moknine'],
  rg_mahdia: ['Chebba', 'Ouled Chamekh'],
  rg_bizerte: ['Bizerte Nord', 'Ras Jebel'],
  rg_medenine: ['Houmt Souk (Djerba)', 'Midoun (Djerba)'],
  rg_kairouan: ['Oueslatia'],
  rg_sidi_bouzid: ['Bir El Hafey'],
  rg_kasserine: ['Thala'],
  rg_beja: ['Nefza'],
  rg_jendouba: ['Tabarka'],
  rg_kef: ['Sakiet Sidi Youssef'],
  rg_siliana: ['Bou Arada'],
  rg_zaghouan: ['Zriba', 'Bir Mcherga'],
  rg_gabes: ['Mareth', 'Matmata'],
  rg_gafsa: ['El Guettar'],
  rg_tozeur: ['Tameghza', 'Chott El Jerid'],
  rg_kebili: ['Souk Lahad', 'Faouar'],
  rg_tataouine: ['Smar'],
};

/** Governorates whose last delegations model the desert fringe (guaranteed legacy + off-grid zones). */
const DESERT_FRINGE: ReadonlySet<NodeId> = new Set(['rg_tataouine', 'rg_kebili', 'rg_tozeur']);

const SECTOR_POOL: Readonly<Record<GovernorateArchetype, readonly string[]>> = {
  urban_dense: ['Centre-Ville', 'Cité Ennour', 'Cité El Wafa', 'Hay Ezzouhour', 'Cité Ibn Khaldoun', 'Zone Industrielle', 'Cité Jardins', 'Hay El Khadra', 'Cité Ettahrir', 'Les Jasmins', 'Hay Errayhane', 'Cité Olympique'],
  coastal_suburban: ['Centre-Ville', 'Zone Touristique', 'Cité Ennasr', 'Hay El Amel', 'Port de Pêche', 'Les Oliviers', 'Cité Ennajah', 'Hay Essalem', 'Lotissement El Bahr'],
  interior_rural: ['Centre-Ville', 'Hay El Jadid', 'Quartier de la Gare', 'Cité Administrative', 'Douar Ezzitoun', 'Cité Ettadhamen', 'Souk Hebdomadaire', 'Hay Ennour'],
  saharan_oasis: ['Centre-Ville', 'Palmeraie', 'Ksar', 'Hay Ennakhil', 'Cité Essalam', 'Zone Agricole', 'Cité El Houda'],
};

const SECTORS_PER_DELEGATION: Readonly<Record<GovernorateArchetype, readonly [number, number]>> = {
  urban_dense: [3, 5],
  coastal_suburban: [3, 4],
  interior_rural: [2, 4],
  saharan_oasis: [2, 3],
};

const BUILDINGS_PER_SECTOR: Readonly<Record<GovernorateArchetype, readonly [number, number]>> = {
  urban_dense: [20, 34],
  coastal_suburban: [12, 22],
  interior_rural: [6, 14],
  saharan_oasis: [4, 10],
};

const TRANSFORMER_KVA: Readonly<Record<GovernorateArchetype, readonly number[]>> = {
  urban_dense: [250, 400, 630],
  coastal_suburban: [160, 250, 400],
  interior_rural: [50, 100, 160],
  saharan_oasis: [25, 50, 100],
};

const PRIMARY_KV: Readonly<Record<GovernorateArchetype, DistributionKv>> = {
  urban_dense: 15,
  coastal_suburban: 30,
  interior_rural: 30,
  saharan_oasis: 30,
};

/** Delegation connectivity mix (smart AMI / legacy / unconnected), cumulative thresholds. */
const CONNECTIVITY_MIX: Readonly<Record<GovernorateArchetype, readonly [number, number]>> = {
  urban_dense: [0.82, 0.98],
  coastal_suburban: [0.62, 0.95],
  interior_rural: [0.35, 0.85],
  saharan_oasis: [0.3, 0.7],
};

const PV_RATIO: Readonly<Record<GovernorateArchetype, number>> = { urban_dense: 0.2, coastal_suburban: 0.45, interior_rural: 0.15, saharan_oasis: 0.4 };
const PV_YIELD: Readonly<Record<GovernorateArchetype, number>> = { urban_dense: 0.58, coastal_suburban: 0.62, interior_rural: 0.6, saharan_oasis: 0.72 };

interface KindSpec {
  readonly kind: BuildingKind;
  readonly weight: number;
  readonly floors: readonly [number, number];
  /** Diversified demand per floor (kW). */
  readonly kwPerFloor: number;
  readonly pvKwp: readonly [number, number];
}

const KIND_SPECS: Readonly<Record<GovernorateArchetype, readonly KindSpec[]>> = {
  urban_dense: [
    { kind: 'residential_tower', weight: 18, floors: [6, 10], kwPerFloor: 4.2, pvKwp: [15, 30] },
    { kind: 'residential_block', weight: 32, floors: [4, 5], kwPerFloor: 3.2, pvKwp: [5, 15] },
    { kind: 'townhouse', weight: 22, floors: [2, 2], kwPerFloor: 2.6, pvKwp: [3, 5] },
    { kind: 'commercial', weight: 18, floors: [2, 3], kwPerFloor: 6.5, pvKwp: [10, 30] },
    { kind: 'villa', weight: 10, floors: [1, 2], kwPerFloor: 3.4, pvKwp: [3, 8] },
  ],
  coastal_suburban: [
    { kind: 'villa', weight: 38, floors: [1, 2], kwPerFloor: 3.4, pvKwp: [3, 8] },
    { kind: 'townhouse', weight: 24, floors: [2, 2], kwPerFloor: 2.6, pvKwp: [3, 5] },
    { kind: 'residential_block', weight: 20, floors: [3, 4], kwPerFloor: 3.2, pvKwp: [5, 12] },
    { kind: 'commercial', weight: 18, floors: [1, 3], kwPerFloor: 6.5, pvKwp: [10, 25] },
  ],
  interior_rural: [
    { kind: 'farmhouse', weight: 45, floors: [1, 1], kwPerFloor: 2.6, pvKwp: [3, 6] },
    { kind: 'townhouse', weight: 30, floors: [1, 2], kwPerFloor: 2.4, pvKwp: [3, 5] },
    { kind: 'workshop', weight: 10, floors: [1, 1], kwPerFloor: 7, pvKwp: [5, 12] },
    { kind: 'villa', weight: 15, floors: [1, 2], kwPerFloor: 3, pvKwp: [3, 6] },
  ],
  saharan_oasis: [
    { kind: 'oasis_house', weight: 55, floors: [1, 1], kwPerFloor: 2.8, pvKwp: [3, 6] },
    { kind: 'farmhouse', weight: 25, floors: [1, 1], kwPerFloor: 2.6, pvKwp: [3, 6] },
    { kind: 'workshop', weight: 10, floors: [1, 1], kwPerFloor: 5, pvKwp: [5, 10] },
    { kind: 'townhouse', weight: 10, floors: [1, 2], kwPerFloor: 2.4, pvKwp: [3, 5] },
  ],
};

interface LayoutSpec {
  readonly streets: number;
  readonly lengthM: number;
  readonly lotSpacingM: number;
  readonly lotWidthM: number;
  readonly lotDepthM: number;
  readonly streetWidthM: number;
}

const LAYOUTS: Readonly<Record<GovernorateArchetype, LayoutSpec>> = {
  urban_dense: { streets: 4, lengthM: 170, lotSpacingM: 26, lotWidthM: 22, lotDepthM: 18, streetWidthM: 8 },
  coastal_suburban: { streets: 3, lengthM: 165, lotSpacingM: 32, lotWidthM: 26, lotDepthM: 22, streetWidthM: 7 },
  interior_rural: { streets: 2, lengthM: 190, lotSpacingM: 46, lotWidthM: 34, lotDepthM: 28, streetWidthM: 6 },
  saharan_oasis: { streets: 2, lengthM: 180, lotSpacingM: 56, lotWidthM: 38, lotDepthM: 32, streetWidthM: 6 },
};

/* ------------------------------------------------------------------------- */
/* Backbone (illustrative)                                                   */
/* ------------------------------------------------------------------------- */

const LINK_PAIRS: readonly (readonly [NodeId, NodeId, TransmissionKv])[] = [
  ['rg_bizerte', 'rg_ben_arous', 400],
  ['rg_ben_arous', 'rg_sousse', 400],
  ['rg_sousse', 'rg_sfax', 400],
  ['rg_sfax', 'rg_gabes', 400],
  ['rg_gabes', 'rg_medenine', 400],
  ['rg_ben_arous', 'rg_nabeul', 225],
  ['rg_ben_arous', 'rg_zaghouan', 225],
  ['rg_manouba', 'rg_beja', 225],
  ['rg_beja', 'rg_jendouba', 225],
  ['rg_kef', 'rg_kasserine', 225],
  ['rg_sousse', 'rg_kairouan', 225],
  ['rg_sfax', 'rg_sidi_bouzid', 225],
  ['rg_sidi_bouzid', 'rg_gafsa', 225],
  ['rg_kasserine', 'rg_gafsa', 225],
  ['rg_gafsa', 'rg_gabes', 225],
  ['rg_ariana', 'rg_tunis', 150],
  ['rg_tunis', 'rg_ben_arous', 150],
  ['rg_ariana', 'rg_manouba', 150],
  ['rg_monastir', 'rg_sousse', 150],
  ['rg_mahdia', 'rg_monastir', 150],
  ['rg_mahdia', 'rg_sfax', 150],
  ['rg_kairouan', 'rg_sidi_bouzid', 150],
  ['rg_kairouan', 'rg_zaghouan', 150],
  ['rg_kasserine', 'rg_sidi_bouzid', 150],
  ['rg_kef', 'rg_siliana', 150],
  ['rg_siliana', 'rg_zaghouan', 150],
  ['rg_jendouba', 'rg_kef', 150],
  ['rg_tozeur', 'rg_kebili', 150],
  ['rg_medenine', 'rg_tataouine', 150],
  ['rg_gafsa', 'rg_tozeur', 90],
  ['rg_kebili', 'rg_gabes', 90],
  ['rg_siliana', 'rg_kairouan', 90],
];

const BORDER_TIES: readonly Omit<CrossBorderTie, 'id'>[] = [
  { neighbour: 'algeria', governorateId: 'rg_jendouba', voltageKv: 225, bearingDeg: 285 },
  { neighbour: 'algeria', governorateId: 'rg_kef', voltageKv: 225, bearingDeg: 270 },
  { neighbour: 'algeria', governorateId: 'rg_kasserine', voltageKv: 150, bearingDeg: 265 },
  { neighbour: 'algeria', governorateId: 'rg_tozeur', voltageKv: 90, bearingDeg: 250 },
  { neighbour: 'libya', governorateId: 'rg_medenine', voltageKv: 225, bearingDeg: 120 },
  { neighbour: 'libya', governorateId: 'rg_tataouine', voltageKv: 90, bearingDeg: 205 },
];

/* ------------------------------------------------------------------------- */
/* Helpers                                                                   */
/* ------------------------------------------------------------------------- */

const SEED_BY_ID: ReadonlyMap<NodeId, GovernorateSeed> = new Map(GOVERNORATE_SEEDS.map((seed) => [seed.id, seed]));

function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function pickWeighted<T extends { readonly weight: number }>(items: readonly T[], value: number): T {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let acc = value * total;
  for (const item of items) {
    acc -= item.weight;
    if (acc < 0) return item;
  }
  return items[items.length - 1] ?? (items[0] as T);
}

function intBetween(min: number, max: number, ...keys: readonly (string | number)[]): number {
  return Math.floor(noiseBetween(min, max + 1, ...keys));
}

function posteSourceFor(seed: GovernorateSeed): PosteSource {
  const archetype = ARCHETYPE_BY_ID[seed.id] ?? 'interior_rural';
  const htb: TransmissionKv = archetype === 'urban_dense' ? 225 : archetype === 'coastal_suburban' ? 225 : archetype === 'interior_rural' ? 150 : 150;
  return { id: `ps_${slug(seed.name)}`, name: seed.substationName, htbKv: htb, htaKv: PRIMARY_KV[archetype] };
}

/* ------------------------------------------------------------------------- */
/* Hierarchy (computed once)                                                 */
/* ------------------------------------------------------------------------- */

interface DelegationBase {
  readonly id: NodeId;
  readonly name: string;
  readonly governorateId: NodeId;
  readonly archetype: GovernorateArchetype;
  readonly connectivity: ConnectivityStatus;
  readonly hub?: NodeGeo;
  readonly anchor: PolarAnchor;
  readonly sectorIds: readonly NodeId[];
}

interface SectorBase {
  readonly id: NodeId;
  readonly name: string;
  readonly delegationId: NodeId;
  readonly governorateId: NodeId;
  readonly archetype: GovernorateArchetype;
  readonly connectivity: ConnectivityStatus;
  readonly anchor: PolarAnchor;
  readonly buildingCount: number;
}

function connectivityFor(archetype: GovernorateArchetype, key: string): ConnectivityStatus {
  const draw = noise('conn', key);
  const [ami, legacy] = CONNECTIVITY_MIX[archetype];
  return draw < ami ? 'smart_ami' : draw < legacy ? 'legacy_electrified' : 'unconnected';
}

const SECTORS = new Map<NodeId, SectorBase>();

const DELEGATIONS: ReadonlyMap<NodeId, readonly DelegationBase[]> = (() => {
  const result = new Map<NodeId, readonly DelegationBase[]>();
  const sectorsOut = SECTORS;
  for (const seed of GOVERNORATE_SEEDS) {
    const archetype = ARCHETYPE_BY_ID[seed.id] ?? 'interior_rural';
    const catalogue = [
      ...seed.delegations.map((d) => ({ id: d.id, name: d.name, hub: { lng: d.hub[0], lat: d.hub[1], placement: 'approximate' as const } })),
      ...(EXTRA_DELEGATIONS[seed.id] ?? []).map((name) => ({ id: `dl_${slug(seed.name)}_${slug(name)}`, name, hub: undefined })),
    ];
    const total = catalogue.length;
    const list = catalogue.map((entry, index): DelegationBase => {
      let connectivity = connectivityFor(archetype, entry.id);
      if (DESERT_FRINGE.has(seed.id)) {
        if (index === total - 1) connectivity = 'unconnected';
        else if (index === total - 2) connectivity = 'legacy_electrified';
        else if (index === 0) connectivity = 'smart_ami';
      }
      // Seeded delegations host the snapshot's monitored (AMI) homes: never wholly unconnected, and their
      // first sector is the smart-metered one those homes are located in (see locateMeterPointData).
      const monitored = entry.hub !== undefined;
      if (monitored && connectivity === 'unconnected') connectivity = 'legacy_electrified';
      const [lo, hi] = SECTORS_PER_DELEGATION[archetype];
      const sectorCount = intBetween(lo, hi, 'sector-count', entry.id);
      const names = [...SECTOR_POOL[archetype]].sort((a, b) => noise('sector-name', entry.id, a) - noise('sector-name', entry.id, b));
      const sectorIds: NodeId[] = [];
      for (let s = 0; s < sectorCount; s += 1) {
        const sectorId = `sc_${entry.id}_${s + 1}`;
        sectorIds.push(sectorId);
        let sectorConn: ConnectivityStatus = connectivity;
        if (connectivity === 'smart_ami' && noise('sector-conn', sectorId) < 0.18) sectorConn = 'legacy_electrified';
        if (connectivity === 'legacy_electrified' && noise('sector-conn', sectorId) < 0.15) sectorConn = 'unconnected';
        if (monitored && s === 0) sectorConn = 'smart_ami';
        const [bLo, bHi] = BUILDINGS_PER_SECTOR[archetype];
        sectorsOut.set(sectorId, {
          id: sectorId,
          name: s === 0 ? (names.includes('Centre-Ville') ? 'Centre-Ville' : (names[0] ?? 'Centre-Ville')) : (names.filter((n) => n !== 'Centre-Ville')[s - 1] ?? `Secteur ${s + 1}`),
          delegationId: entry.id,
          governorateId: seed.id,
          archetype,
          connectivity: sectorConn,
          anchor: s === 0 ? { angleDeg: round(noiseBetween(0, 360, 'sec-a', sectorId), 0), reach: 0.12 } : { angleDeg: round(((s - 1) / Math.max(1, sectorCount - 1)) * 360 + noiseBetween(-25, 25, 'sec-a', sectorId), 0), reach: round(noiseBetween(0.5, 0.72, 'sec-r', sectorId), 2) },
          buildingCount: intBetween(bLo, bHi, 'bldg-count', sectorId),
        });
      }
      return {
        id: entry.id,
        name: entry.name,
        governorateId: seed.id,
        archetype,
        connectivity,
        hub: entry.hub,
        anchor: { angleDeg: round((index * 137.5 + noiseBetween(-20, 20, 'del-a', entry.id)) % 360, 0), reach: round(noiseBetween(0.42, 0.82, 'del-r', entry.id), 2) },
        sectorIds,
      };
    });
    result.set(seed.id, list);
  }
  return result;
})();

const DELEGATION_BY_ID: ReadonlyMap<NodeId, DelegationBase> = new Map([...DELEGATIONS.values()].flatMap((list) => list.map((d) => [d.id, d] as const)));

/* ------------------------------------------------------------------------- */
/* Street view                                                               */
/* ------------------------------------------------------------------------- */

const STREET_CACHE = new Map<NodeId, SectorStreetView>();

function rotate(eastM: number, northM: number, bearingDeg: number): readonly [number, number] {
  const r = (bearingDeg * Math.PI) / 180;
  return [round(eastM * Math.cos(r) + northM * Math.sin(r), 2), round(-eastM * Math.sin(r) + northM * Math.cos(r), 2)];
}

function buildStreetView(sector: SectorBase): SectorStreetView {
  const archetype = sector.archetype;
  const layout = LAYOUTS[archetype];
  const bearing = Math.round(noiseBetween(0, 180, 'street-bearing', sector.id) / 5) * 5;
  const pitch = layout.lotDepthM * 2 + layout.streetWidthM + 6;
  const streets: StreetSegment[] = [];
  const slots: { eastM: number; northM: number; side: 1 | -1; street: number }[] = [];
  const perSide = Math.floor(layout.lengthM / layout.lotSpacingM);
  for (let s = 0; s < layout.streets; s += 1) {
    const north = (s - (layout.streets - 1) / 2) * pitch;
    streets.push({ id: `${sector.id}_st${s + 1}`, fromM: rotate(-layout.lengthM / 2, north, bearing), toM: rotate(layout.lengthM / 2, north, bearing), widthM: layout.streetWidthM });
    for (const side of [1, -1] as const) {
      for (let k = 0; k < perSide; k += 1) {
        slots.push({ eastM: (k - (perSide - 1) / 2) * layout.lotSpacingM, northM: north + side * (layout.streetWidthM / 2 + layout.lotDepthM / 2 + 1), side, street: s });
      }
    }
  }
  // Entry spine: a cross street joining the ends of the parallel streets; the MT/BT post stands just outside it.
  const spanNorth = ((layout.streets - 1) / 2) * pitch;
  const spineEast = -layout.lengthM / 2;
  if (layout.streets > 1) streets.push({ id: `${sector.id}_spine`, fromM: rotate(spineEast, -spanNorth - layout.streetWidthM / 2, bearing), toM: rotate(spineEast, spanNorth + layout.streetWidthM / 2, bearing), widthM: layout.streetWidthM });
  const posteNorth = layout.streets % 2 === 1 ? 0 : pitch / 2;
  const posteM = rotate(spineEast - layout.streetWidthM / 2 - 7, posteNorth, bearing);
  const count = Math.min(sector.buildingCount, slots.length);
  const order = slots.map((_, i) => i).sort((a, b) => noise('slot', sector.id, a) - noise('slot', sector.id, b));
  const occupied = new Set(order.slice(0, count));
  const lots: StreetLot[] = [];
  const buildings: StreetBuilding[] = [];
  const specs = KIND_SPECS[archetype];
  let n = 0;
  slots.forEach((slot, i) => {
    const lotId = `${sector.id}_lot${(i + 1).toString().padStart(2, '0')}`;
    const [east, north] = rotate(slot.eastM, slot.northM, bearing);
    const streetNorth = slot.northM - slot.side * (layout.streetWidthM / 2 + layout.lotDepthM / 2 + 1);
    const dropFrom = rotate(slot.eastM, streetNorth, bearing);
    let buildingId: string | null = null;
    if (occupied.has(i)) {
      n += 1;
      buildingId = `bd_${sector.id}_${n.toString().padStart(2, '0')}`;
      const spec = pickWeighted(specs, noise('kind', buildingId));
      const floors = intBetween(spec.floors[0], spec.floors[1], 'floors', buildingId);
      const draw = noise('b-conn', buildingId);
      const connectivity: ConnectivityStatus =
        sector.connectivity === 'smart_ami'
          ? draw < (archetype === 'urban_dense' ? 0.9 : archetype === 'saharan_oasis' ? 0.7 : 0.8) ? 'smart_ami' : draw < (archetype === 'saharan_oasis' ? 0.9 : 0.97) ? 'legacy_electrified' : 'unconnected'
          : sector.connectivity === 'legacy_electrified'
            ? draw < 0.9 ? 'legacy_electrified' : 'unconnected'
            : 'unconnected';
      const hasPv = connectivity === 'smart_ami' && noise('pv', buildingId) < PV_RATIO[archetype];
      const pvKwp = hasPv ? round(noiseBetween(spec.pvKwp[0], spec.pvKwp[1], 'pv-size', buildingId), 1) : null;
      // Faults are never generated here: building states come only from persisted incidents (see applyOverlay).
      const state: NodeState = connectivity === 'smart_ami' && hasPv ? 'prosumer_exporting' : 'normal';
      const loadKw = connectivity === 'smart_ami' ? round(spec.kwPerFloor * floors * noiseBetween(0.8, 1.25, 'load', buildingId), 1) : null;
      buildings.push({ id: buildingId, name: `${sector.name} · ${n.toString().padStart(2, '0')}`, lotId, kind: spec.kind, floors, connectivity, pvKwp, loadKw, state });
    }
    lots.push({ id: lotId, eastM: east, northM: north, widthM: layout.lotWidthM, depthM: layout.lotDepthM, rotationDeg: bearing, buildingId, dropFromM: dropFrom });
  });
  return { sector: sectorSummary(sector, buildings), archetype, posteM, streets, lots, buildings, provenance: 'simulated' };
}

function sectorSummary(sector: SectorBase, buildings: readonly StreetBuilding[]): SectorSummary {
  const archetype = sector.archetype;
  const amiLoad = buildings.reduce((sum, b) => sum + (b.loadKw ?? 0), 0);
  // Legacy meters report no telemetry: the sector shows an estimated aggregate instead of invented readings.
  const legacyEstimate = buildings.filter((b) => b.connectivity === 'legacy_electrified').length * noiseBetween(3, 5, 'legacy-kw', sector.id);
  const loadKw = sector.connectivity === 'unconnected' && amiLoad === 0 && legacyEstimate === 0 ? null : round(amiLoad + legacyEstimate, 1);
  const allowed = TRANSFORMER_KVA[archetype];
  const rating = allowed.find((kva) => kva * 0.85 >= (loadKw ?? 0)) ?? allowed[allowed.length - 1] ?? 100;
  const transformer: PosteMtBt = {
    id: `PT-${sector.id.replace(/^sc_/, '').toUpperCase().slice(-14)}`,
    name: `Poste ${sector.name}`,
    ratingKva: rating,
    primaryKv: PRIMARY_KV[archetype],
    loadPct: loadKw === null ? 0 : Math.min(99, Math.round((loadKw / (rating * 0.92)) * 100)),
  };
  const pvExportKw = round(buildings.reduce((sum, b) => sum + (b.connectivity === 'smart_ami' ? (b.pvKwp ?? 0) * PV_YIELD[archetype] : 0), 0), 1);
  return {
    status: sectorStatus(sector.connectivity, buildings, transformer.loadPct, 0),
    id: sector.id,
    name: sector.name,
    delegationId: sector.delegationId,
    connectivity: sector.connectivity,
    buildingCount: buildings.length,
    transformer,
    loadKw,
    pvExportKw,
    activeFaults: 0,
    anchor: sector.anchor,
  };
}

/**
 * Leaf status (see src/lib/tierStatus.ts): only smart-metered sectors report telemetry, so legacy
 * and unconnected sectors keep their no-telemetry tone instead of an invented "nominal".
 */
const ALERT_STATES: ReadonlySet<NodeState> = new Set(['ai_anomaly', 'confirmed_fault', 'power_off', 'under_investigation']);

function sectorStatus(connectivity: ConnectivityStatus, buildings: readonly StreetBuilding[], loadPct: number, activeIncidents: number): TierStatus {
  if (connectivity !== 'smart_ami') return connectivity === 'legacy_electrified' ? 'legacy' : 'unconnected';
  const metered = Math.max(1, buildings.filter((b) => b.connectivity === 'smart_ami').length);
  const faults = buildings.filter((b) => b.state === 'confirmed_fault' || b.state === 'power_off').length;
  const alerts = buildings.filter((b) => ALERT_STATES.has(b.state)).length;
  if (loadPct >= OVERLOAD_PCT || faults / metered >= ALERT_SHARE) return 'critical';
  if (loadPct >= STRESS_PCT || faults > 0 || activeIncidents > 0 || alerts / metered >= ALERT_SHARE) return 'warning';
  return 'nominal';
}

function baseStreetViewOf(sectorId: NodeId): SectorStreetView {
  const cached = STREET_CACHE.get(sectorId);
  if (cached !== undefined) return cached;
  const sector = SECTORS.get(sectorId);
  if (sector === undefined) throw new Error(`Unknown sector ${sectorId}`);
  const view = buildStreetView(sector);
  STREET_CACHE.set(sectorId, view);
  return view;
}

/* ------------------------------------------------------------------------- */
/* Persisted incidents → tier overlay (the only source of faults)            */
/* ------------------------------------------------------------------------- */

interface TierOverlay {
  /** Active incidents per sector. Each incident counts once, in the sector of its first affected home. */
  readonly incidentsBySector: ReadonlyMap<NodeId, number>;
  /** Worst imposed state per building, for every home an active incident affects. */
  readonly stateBySector: ReadonlyMap<NodeId, ReadonlyMap<string, NodeState>>;
}

const EMPTY_OVERLAY: TierOverlay = { incidentsBySector: new Map(), stateBySector: new Map() };
let overlay: TierOverlay = EMPTY_OVERLAY;

function buildOverlay(incidents: readonly Incident[]): TierOverlay {
  const incidentsBySector = new Map<NodeId, number>();
  const stateBySector = new Map<NodeId, Map<string, NodeState>>();
  for (const incident of incidents) {
    if (!isActiveIncident(incident)) continue;
    const state = incidentNodeState(incident);
    const homes = incident.affectedHouseIds.length > 0 ? incident.affectedHouseIds : housesUnder(incident.nodeId).slice(0, 1).map((h) => h.id);
    let counted = false;
    for (const houseId of homes) {
      const house = HOUSE_BY_ID.get(houseId);
      const location = house === undefined ? null : locateMeterPointData(houseId, house.neighborhoodId);
      if (location === null) continue;
      if (!counted) {
        incidentsBySector.set(location.sectorId, (incidentsBySector.get(location.sectorId) ?? 0) + 1);
        counted = true;
      }
      if (state === null) continue;
      const buildings = stateBySector.get(location.sectorId) ?? new Map<string, NodeState>();
      const current = buildings.get(location.buildingId);
      if (current === undefined || NODE_STATE_SEVERITY[state] > NODE_STATE_SEVERITY[current]) buildings.set(location.buildingId, state);
      stateBySector.set(location.sectorId, buildings);
    }
  }
  return { incidentsBySector, stateBySector };
}

/** Runs a synchronous read with the overlay of the given persisted incidents applied. */
function withIncidents<T>(incidents: readonly Incident[], read: () => T): T {
  const previous = overlay;
  overlay = incidents.length === 0 ? EMPTY_OVERLAY : buildOverlay(incidents);
  try {
    return read();
  } finally {
    overlay = previous;
  }
}

function streetViewOf(sectorId: NodeId): SectorStreetView {
  const base = baseStreetViewOf(sectorId);
  const count = overlay.incidentsBySector.get(sectorId) ?? 0;
  const states = overlay.stateBySector.get(sectorId);
  if (count === 0 && states === undefined) return base;
  const buildings = base.buildings.map((b) => {
    const imposed = states?.get(b.id);
    return imposed === undefined ? b : { ...b, state: imposed };
  });
  const sector: SectorSummary = {
    ...base.sector,
    activeFaults: count,
    status: sectorStatus(base.sector.connectivity, buildings, base.sector.transformer.loadPct, count),
  };
  return { ...base, sector, buildings };
}

/* ------------------------------------------------------------------------- */
/* Public tiered reads                                                       */
/* ------------------------------------------------------------------------- */

function countsOfDelegations(delegations: readonly DelegationBase[]): TierCounts {
  let sectors = 0;
  let buildings = 0;
  for (const d of delegations) {
    sectors += d.sectorIds.length;
    for (const id of d.sectorIds) buildings += SECTORS.get(id)?.buildingCount ?? 0;
  }
  return { delegations: delegations.length, sectors, buildings };
}

function delegationStatus(base: DelegationBase): TierStatus {
  return rollUpTierStatus(base.sectorIds.map((id) => streetViewOf(id).sector.status));
}

/** Share of a post's nameplate used as the loading basis (matches the sector `loadPct` rule). */
const POST_LOADING_BASIS = 0.92;

function statusCounts(statuses: readonly TierStatus[]): TierStatusCounts {
  const counts: Record<TierStatus, number> = { critical: 0, warning: 0, nominal: 0, legacy: 0, unconnected: 0 };
  for (const status of statuses) counts[status] += 1;
  return counts;
}

/** Aggregates the street views of the given sectors into one hover-card metrics block. */
function metricsOfSectors(sectorIds: readonly NodeId[]): TierMetrics {
  let loadKw = 0;
  let connectedLoadKw = 0;
  let pvKw = 0;
  let pvSites = 0;
  let incidents = 0;
  let ratedKva = 0;
  const byConn: Record<ConnectivityStatus, number> = { smart_ami: 0, legacy_electrified: 0, unconnected: 0 };
  for (const id of sectorIds) {
    const view = streetViewOf(id);
    const sector = view.sector;
    loadKw += sector.loadKw ?? 0;
    pvKw += sector.pvExportKw;
    incidents += sector.activeFaults;
    if (sector.connectivity !== 'unconnected') {
      ratedKva += sector.transformer.ratingKva;
      connectedLoadKw += sector.loadKw ?? 0;
    }
    for (const b of view.buildings) {
      byConn[b.connectivity] += 1;
      if (b.connectivity === 'smart_ami' && b.pvKwp !== null) pvSites += 1;
    }
  }
  return {
    loadMw: round(loadKw / 1000, 1),
    pvMw: round(pvKw / 1000, 2),
    pvSites,
    activeIncidents: incidents,
    ratedMva: round(ratedKva / 1000, 1),
    utilizationPct: ratedKva === 0 ? 0 : Math.min(99, Math.round((connectedLoadKw / (ratedKva * POST_LOADING_BASIS)) * 100)),
    buildingsByConnectivity: byConn,
  };
}

function sectorIdsOfGovernorate(governorateId: NodeId): readonly NodeId[] {
  return (DELEGATIONS.get(governorateId) ?? []).flatMap((d) => d.sectorIds);
}

function governorateSummary(seed: GovernorateSeed): GovernorateTierSummary {
  const delegationStatuses = (DELEGATIONS.get(seed.id) ?? []).map(delegationStatus);
  return {
    status: rollUpTierStatus(delegationStatuses),
    childStatus: statusCounts(delegationStatuses),
    metrics: metricsOfSectors(sectorIdsOfGovernorate(seed.id)),
    governorateId: seed.id,
    iso: seed.iso,
    name: seed.name,
    archetype: ARCHETYPE_BY_ID[seed.id] ?? 'interior_rural',
    dispatchRegionId: DISPATCH_BY_ID[seed.id] ?? 'grand_tunis',
    counts: countsOfDelegations(DELEGATIONS.get(seed.id) ?? []),
    posteSource: posteSourceFor(seed),
    loadMw: round((DELEGATIONS.get(seed.id) ?? []).reduce((sum, d) => sum + d.sectorIds.reduce((acc, id) => acc + (streetViewOf(id).sector.loadKw ?? 0), 0), 0) / 1000, 1),
  };
}

function sumCounts(items: readonly TierCounts[]): TierCounts {
  return items.reduce((acc, c) => ({ delegations: acc.delegations + c.delegations, sectors: acc.sectors + c.sectors, buildings: acc.buildings + c.buildings }), { delegations: 0, sectors: 0, buildings: 0 });
}

export function getNationalOverviewData(incidents: readonly Incident[] = []): NationalOverview {
  return withIncidents(incidents, nationalOverview);
}

function nationalOverview(): NationalOverview {
  const governorates = GOVERNORATE_SEEDS.map(governorateSummary);
  const dispatchRegions: DispatchRegionSummary[] = DISPATCH_REGION_IDS.map((id) => {
    const members = governorates.filter((g) => g.dispatchRegionId === id);
    return {
      id,
      metrics: metricsOfSectors(members.flatMap((g) => sectorIdsOfGovernorate(g.governorateId))),
      governorateIds: members.map((g) => g.governorateId),
      counts: sumCounts(members.map((g) => g.counts)),
      loadMw: round(members.reduce((sum, g) => sum + g.loadMw, 0), 1),
      status: rollUpTierStatus(members.map((g) => g.status)),
      governorateStatus: Object.fromEntries(members.map((g) => [g.governorateId, g.status])),
    };
  });
  const transmission: TransmissionLink[] = LINK_PAIRS.map(([from, to, kv]) => ({ id: `tl_${from}_${to}`, fromGovernorateId: from, toGovernorateId: to, voltageKv: kv }));
  const crossBorder: CrossBorderTie[] = BORDER_TIES.map((tie) => ({ ...tie, id: `xb_${tie.neighbour}_${tie.governorateId}` }));
  return { dispatchRegions, transmission, crossBorder, counts: sumCounts(dispatchRegions.map((r) => r.counts)), metrics: metricsOfSectors(governorates.flatMap((g) => sectorIdsOfGovernorate(g.governorateId))), provenance: 'simulated' };
}

export function getRegionDetailData(id: DispatchRegionId, incidents: readonly Incident[] = []): RegionDetail {
  return withIncidents(incidents, () => regionDetail(id));
}

function regionDetail(id: DispatchRegionId): RegionDetail {
  const governorates = GOVERNORATE_SEEDS.filter((seed) => DISPATCH_BY_ID[seed.id] === id).map(governorateSummary);
  return { id, governorates, posteSources: governorates.map((g) => g.posteSource), provenance: 'simulated' };
}

function delegationSummary(base: DelegationBase): DelegationTierSummary {
  let buildings = 0;
  let load = 0;
  let measured = false;
  for (const sectorId of base.sectorIds) {
    const view = streetViewOf(sectorId);
    buildings += view.sector.buildingCount;
    if (view.sector.loadKw !== null) {
      load += view.sector.loadKw;
      measured = true;
    }
  }
  return {
    id: base.id,
    name: base.name,
    governorateId: base.governorateId,
    connectivity: base.connectivity,
    sectorCount: base.sectorIds.length,
    buildingCount: buildings,
    loadKw: measured ? round(load, 1) : null,
    status: delegationStatus(base),
    childStatus: statusCounts(base.sectorIds.map((id) => streetViewOf(id).sector.status)),
    metrics: metricsOfSectors(base.sectorIds),
    hub: base.hub,
    anchor: base.anchor,
  };
}

export function getGovernorateDetailData(governorateId: NodeId, incidents: readonly Incident[] = []): GovernorateDetail | null {
  return withIncidents(incidents, () => governorateDetail(governorateId));
}

function governorateDetail(governorateId: NodeId): GovernorateDetail | null {
  const seed = SEED_BY_ID.get(governorateId);
  if (seed === undefined) return null;
  return { governorate: governorateSummary(seed), delegations: (DELEGATIONS.get(governorateId) ?? []).map(delegationSummary), provenance: 'simulated' };
}

export function getDelegationDetailData(delegationId: NodeId, incidents: readonly Incident[] = []): DelegationDetail | null {
  return withIncidents(incidents, () => delegationDetail(delegationId));
}

function delegationDetail(delegationId: NodeId): DelegationDetail | null {
  const base = DELEGATION_BY_ID.get(delegationId);
  const seed = base === undefined ? undefined : SEED_BY_ID.get(base.governorateId);
  if (base === undefined || seed === undefined) return null;
  return {
    delegation: delegationSummary(base),
    archetype: base.archetype,
    posteSource: posteSourceFor(seed),
    sectors: base.sectorIds.map((id) => streetViewOf(id).sector),
    provenance: 'simulated',
  };
}

export function getSectorStreetViewData(sectorId: NodeId, incidents: readonly Incident[] = []): SectorStreetView | null {
  return SECTORS.has(sectorId) ? withIncidents(incidents, () => streetViewOf(sectorId)) : null;
}

/** Governorate id that owns a delegation (search / deep links). */
export function governorateOfDelegation(delegationId: NodeId): NodeId | null {
  return DELEGATION_BY_ID.get(delegationId)?.governorateId ?? null;
}

/**
 * Deep link for a monitored home: picks, deterministically, a connected sector of the home's
 * delegation and a smart-meter building in it to stand in for the home's meter point
 * (illustrative placement, simulated data). `null` when the delegation is not in the hierarchy.
 */
export function locateMeterPointData(houseId: NodeId, delegationId: NodeId): MeterPointLocation | null {
  const base = DELEGATION_BY_ID.get(delegationId);
  if (base === undefined || base.sectorIds.length === 0) return null;
  const views = base.sectorIds.map(baseStreetViewOf);
  const rank = (view: SectorStreetView) => (view.sector.connectivity === 'smart_ami' ? 0 : view.sector.connectivity === 'legacy_electrified' ? 1 : 2);
  const best = Math.min(...views.map(rank));
  const candidates = views.filter((view) => rank(view) === best);
  const view = candidates[Math.floor(noise('meter-sector', houseId) * candidates.length)] ?? views[0];
  if (view === undefined) return null;
  const metered = view.buildings.filter((b) => b.connectivity === 'smart_ami');
  const pool = metered.length > 0 ? metered : view.buildings.filter((b) => b.connectivity !== 'unconnected');
  const building = pool[Math.floor(noise('meter-building', houseId) * pool.length)] ?? view.buildings[0];
  if (building === undefined) return null;
  return {
    houseId,
    dispatchRegionId: DISPATCH_BY_ID[base.governorateId] ?? 'grand_tunis',
    governorateId: base.governorateId,
    delegationId,
    sectorId: view.sector.id,
    buildingId: building.id,
    provenance: 'simulated',
  };
}

/** Totals for documentation and dev checks. */
export function tierTotals(): TierCounts & { readonly perGovernorate: readonly { id: NodeId; delegations: number; sectors: number; buildings: number; min: number; max: number }[] } {
  const overview = getNationalOverviewData();
  const perGovernorate = GOVERNORATE_SEEDS.map((seed) => {
    const list = DELEGATIONS.get(seed.id) ?? [];
    const counts = list.flatMap((d) => d.sectorIds).map((id) => SECTORS.get(id)?.buildingCount ?? 0);
    const c = countsOfDelegations(list);
    return { id: seed.id, ...c, min: Math.min(...counts), max: Math.max(...counts) };
  });
  return { ...overview.counts, perGovernorate };
}
