/**
 * Deterministic mock implementation of IDataService.
 * ---------------------------------------------------------------------------
 * Reads static topology + the deterministic energy model, and reads/writes
 * mutable demo data (requests, incidents, audit, imports, scenarios) through
 * the persisted Zustand store. Components never import this file.
 */
import type {
  AgentPipelineRun,
  AnomalyType,
  AreaAggregate,
  AreaNode,
  AuditAction,
  AuditLogEntry,
  AuditLogFilter,
  AuditTargetType,
  CapacityPoint,
  CapacityRange,
  CapacitySeries,
  ClientKpis,
  ClientRequest,
  ConsumptionPoint,
  ConsumptionSeries,
  ConsumptionView,
  CsvValidationReport,
  DemoUserId,
  EcoTipId,
  FaultScenarioId,
  GridNode,
  DatasetInfo,
  GridSnapshot,
  HouseId,
  HouseNode,
  ImportedDataset,
  Incident,
  IncidentFilter,
  IncidentId,
  IncidentPriority,
  IncidentStatus,
  LocalizedText,
  MonthlyEnergyReport,
  MonthlyTrendPoint,
  NewClientRequestInput,
  NodeId,
  NodeSearchResult,
  NodeState,
  NodeStateCounts,
  PeakCallout,
  PlatformServiceId,
  RegionalStatus,
  RequestUpdateInput,
  ServiceHealth,
  ServiceHealthStatus,
  SolarAdvisorEstimate,
  RoofOrientation,
  SolarAdvisorInput,
  SupervisorDecision,
  SupervisorDecisionInput,
  TimeBucket,
  TriggeredScenario,
  BreadcrumbItem,
} from '@/types';
import type { TransformerInfo } from '@/types';
import { BATTERY_SIZE_RANGE_KWH, CAPACITY_RANGE_BUCKET, PANEL_AREA_M2, PANEL_COUNT_RANGE, INCIDENT_PRIORITIES, NODE_STATE_SEVERITY, PLATFORM_SERVICE_IDS } from '@/types';
import { useDemoStore } from '@/store/useDemoStore';
import { DataServiceError, type ClientRequestFilter, type IDataService } from './dataService';
import {
  createBaselineData,
  formatDatasetId,
  formatIncidentId,
  formatRequestId,
  formatScenarioInstanceId,
  iso,
  makeAuditEntry,
  makeIncident,
  type DemoDataState,
} from './mock/baseline';
import { buildCsvTemplate, validateCsvContent } from './mock/csv';
import {
  DAY_MS,
  GRID_EMISSION_KG_PER_KWH,
  HOUR_MS,
  daysInMonth,
  demandProfileHour,
  houseAnnualDemandKwh,
  houseHourFlows,
  houseMonthFlows,
  localParts,
  localToEpoch,
  meterReadingNow,
  pvShapeForMonth,
  pvYieldForMonth,
  seasonalDemand,
  startOfLocalDay,
  startOfLocalHour,
  type HourFlows,
  type MeterCondition,
} from './mock/energyModel';
import { buildPipelineRun, findScenario, SCENARIOS } from './mock/narratives';
import { clamp, DEMO_SEED, noise, noiseBetween, round } from './mock/random';
import {
  CAPACITY_KW_PER_HOUSE,
  COUNTRY_ID,
  DEMO_USERS,
  HOUSE_BY_ID,
  HOUSES,
  NEIGHBORHOODS,
  REGION_BY_ID,
  REGIONS,
  findDemoUser,
  housesUnder,
  isKnownNode,
  type HouseDef,
} from './mock/topology';
import { getDelegationDetailData, getGovernorateDetailData, getNationalOverviewData, getRegionDetailData, getSectorStreetViewData, locateMeterPointData } from './mock/tiers';

/* ========================================================================= */
/* Helpers                                                                   */
/* ========================================================================= */

const ACTIVE_STATUSES: readonly IncidentStatus[] = ['awaiting_decision', 'approved', 'dispatched'];
const MEASURED_WINDOW_DAYS = 90;

/** Every snapshot this adapter serves is the deterministic frontend demo seed. */
const DEMO_DATASET: DatasetInfo = { origin: 'demo_seed', seed: DEMO_SEED, version: 'demo-2026.12-tn24' };

function data(): DemoDataState {
  return useDemoStore.getState().data;
}

function emptyCounts(): Record<NodeState, number> {
  return {
    normal: 0,
    ai_anomaly: 0,
    confirmed_fault: 0,
    power_off: 0,
    under_investigation: 0,
    prosumer_exporting: 0,
  };
}

function isActive(incident: Incident): boolean {
  return ACTIVE_STATUSES.includes(incident.status);
}

/** Node state an incident imposes on the houses it affects (null = none). */
function stateFromIncident(incident: Incident): NodeState | null {
  const outageMeasured = incident.ai.anomalyType === 'outage' && incident.source !== 'client_request';
  switch (incident.status) {
    case 'awaiting_decision':
      return outageMeasured ? 'power_off' : 'ai_anomaly';
    case 'approved':
      return outageMeasured ? 'power_off' : 'confirmed_fault';
    case 'dispatched':
      return 'under_investigation';
    case 'resolved':
    case 'rejected':
      return null;
  }
}

interface HouseCondition extends MeterCondition {
  readonly incidentId: IncidentId | null;
}

function houseConditions(incidents: readonly Incident[]): Map<HouseId, HouseCondition> {
  const result = new Map<HouseId, HouseCondition>();
  for (const incident of incidents) {
    const state = stateFromIncident(incident);
    if (state === null) continue;
    for (const houseId of incident.affectedHouseIds) {
      const current = result.get(houseId);
      if (current === undefined || NODE_STATE_SEVERITY[state] > NODE_STATE_SEVERITY[current.state]) {
        result.set(houseId, { state, anomalyType: incident.ai.anomalyType, incidentId: incident.id });
      }
    }
  }
  return result;
}

function baseState(house: HouseDef): NodeState {
  return house.isProsumer ? 'prosumer_exporting' : 'normal';
}

/** Import energy over [start, end) with partial-hour weighting. */
function importBetween(house: HouseDef, startMs: number, endMs: number): number {
  let total = 0;
  for (let hour = startOfLocalHour(startMs); hour < endMs; hour += HOUR_MS) {
    const overlap = Math.min(endMs, hour + HOUR_MS) - Math.max(startMs, hour);
    if (overlap <= 0) continue;
    total += houseHourFlows(house, hour).importKwh * (overlap / HOUR_MS);
  }
  return total;
}

function exportBetween(house: HouseDef, startMs: number, endMs: number): number {
  let total = 0;
  for (let hour = startOfLocalHour(startMs); hour < endMs; hour += HOUR_MS) {
    const overlap = Math.min(endMs, hour + HOUR_MS) - Math.max(startMs, hour);
    if (overlap <= 0) continue;
    total += houseHourFlows(house, hour).exportKwh * (overlap / HOUR_MS);
  }
  return total;
}

function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return round(((current - previous) / previous) * 100, 1);
}

function requireHouse(houseId: HouseId): HouseDef {
  const house = HOUSE_BY_ID.get(houseId);
  if (house === undefined) throw new DataServiceError('not_found', `Unknown house ${houseId}`);
  return house;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  return sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? upper) + upper) / 2 : upper;
}

/* ========================================================================= */
/* Grid snapshot                                                             */
/* ========================================================================= */

let snapshotCache: { key: string; incidents: readonly Incident[]; snapshot: GridSnapshot } | null = null;

function buildHouseNode(house: HouseDef, nowMs: number, condition: HouseCondition | undefined): HouseNode {
  const state = condition?.state ?? baseState(house);
  const meterCondition: MeterCondition = { state, anomalyType: condition?.anomalyType ?? null };
  const silent = condition?.anomalyType === 'communication_loss' && condition.state !== 'under_investigation';
  const reading = meterReadingNow(house, nowMs, meterCondition);
  const slotStart = Math.floor(nowMs / 300_000) * 300_000;
  return {
    id: house.id,
    level: 'house',
    name: house.id,
    parentId: house.neighborhoodId,
    childIds: [],
    state,
    isProsumer: house.isProsumer,
    installedPvKwp: house.installedPvKwp,
    activeIncidentId: condition?.incidentId ?? null,
    geo: { lng: house.lot[0], lat: house.lot[1], placement: 'illustrative' },
    loadClass: house.loadClass,
    block: house.block,
    telemetry: silent
      ? {
          meterId: house.meterId,
          lastReadingAt: iso(slotStart - 6 * HOUR_MS),
          activePowerKw: null,
          voltageV: null,
          todayEnergyKwh: null,
          exportPowerKw: null,
          exportedLast24hKwh: null,
          provenance: 'measured',
        }
      : {
          meterId: house.meterId,
          lastReadingAt: iso(slotStart),
          activePowerKw: reading.activePowerKw,
          voltageV: reading.voltageV,
          todayEnergyKwh: round(importBetween(house, startOfLocalDay(nowMs), nowMs), 2),
          exportPowerKw: house.isProsumer ? reading.exportPowerKw : null,
          exportedLast24hKwh: house.isProsumer ? round(exportBetween(house, nowMs - DAY_MS, nowMs), 2) : null,
          provenance: 'measured',
        },
  };
}

function rollUp(id: NodeId, level: AreaNode['level'], name: string, parentId: NodeId | null, childIds: readonly NodeId[], houses: readonly HouseNode[], nowMs: number): AreaNode {
  const counts = emptyCounts();
  let worst: NodeState = 'normal';
  let load = 0;
  let green = 0;
  for (const house of houses) {
    counts[house.state] += 1;
    const effective: NodeState = house.state === 'prosumer_exporting' ? 'normal' : house.state;
    if (NODE_STATE_SEVERITY[effective] > NODE_STATE_SEVERITY[worst]) worst = effective;
    load += house.telemetry.activePowerKw ?? 0;
    const def = HOUSE_BY_ID.get(house.id);
    if (def !== undefined && house.state !== 'power_off') {
      green += houseHourFlows(def, startOfLocalHour(nowMs)).pvKwh;
    }
  }
  return {
    id,
    level,
    name,
    parentId,
    childIds,
    state: worst,
    houseCount: houses.length,
    stateCounts: counts,
    totalLoadKw: round(load, 1),
    greenGenerationKw: round(green, 1),
    capacityKw: round(houses.length * CAPACITY_KW_PER_HOUSE, 1),
    provenance: 'simulated',
  };
}

/** Standard MV/LV distribution transformer sizes (kVA); the demo picks the smallest that covers an area at 0.9 power factor. */
const STANDARD_TRANSFORMER_KVA: readonly number[] = [25, 50, 100, 160, 250, 400, 630];

function transformerFor(feederId: string, houseCount: number): TransformerInfo {
  const requiredKw = houseCount * CAPACITY_KW_PER_HOUSE;
  const ratingKva = STANDARD_TRANSFORMER_KVA.find((size) => size * 0.9 >= requiredKw) ?? STANDARD_TRANSFORMER_KVA[STANDARD_TRANSFORMER_KVA.length - 1] ?? 630;
  return { transformerId: `${feederId}-T1`, ratingKva, kind: 'mv_lv' };
}

function buildSnapshot(nowMs: number): GridSnapshot {
  const { incidents } = data();
  const slot = Math.floor(nowMs / 300_000);
  const key = slot.toString();
  if (snapshotCache !== null && snapshotCache.key === key && snapshotCache.incidents === incidents) {
    return snapshotCache.snapshot;
  }
  const conditions = houseConditions(incidents);
  const nodes: Record<NodeId, GridNode> = {};
  const houseNodes = new Map<HouseId, HouseNode>();
  for (const house of HOUSES) {
    const node = buildHouseNode(house, nowMs, conditions.get(house.id));
    houseNodes.set(house.id, node);
    nodes[house.id] = node;
  }
  const collect = (defs: readonly HouseDef[]): HouseNode[] =>
    defs.map((def) => houseNodes.get(def.id)).filter((node): node is HouseNode => node !== undefined);

  for (const neighborhood of NEIGHBORHOODS) {
    const defs = housesUnder(neighborhood.id);
    const region = REGION_BY_ID.get(neighborhood.regionId);
    nodes[neighborhood.id] = {
      ...rollUp(
        neighborhood.id,
        'neighborhood',
        neighborhood.name,
        neighborhood.regionId,
        defs.map((def) => def.id),
        collect(defs),
        nowMs,
      ),
      geo: { lng: neighborhood.hub[0], lat: neighborhood.hub[1], placement: 'approximate' },
      transformer: transformerFor(neighborhood.feederId, defs.length),
      ...(region === undefined
        ? {}
        : {
            feeder: {
              substationName: region.substationName,
              substationGeo: { lng: region.substation[0], lat: region.substation[1], placement: 'approximate' },
              feederId: neighborhood.feederId,
            },
          }),
    };
  }
  for (const region of REGIONS) {
    nodes[region.id] = {
      ...rollUp(
        region.id,
        'region',
        region.name,
        COUNTRY_ID,
        NEIGHBORHOODS.filter((n) => n.regionId === region.id).map((n) => n.id),
        collect(housesUnder(region.id)),
        nowMs,
      ),
      geo: { lng: region.substation[0], lat: region.substation[1], placement: 'approximate' },
      isoCode: region.iso,
      energyProfile: region.profile,
      feeder: {
        substationName: region.substationName,
        substationGeo: { lng: region.substation[0], lat: region.substation[1], placement: 'approximate' },
        feederId: `${region.iso.replace('TN-', 'S')}-00`,
      },
    };
  }
  nodes[COUNTRY_ID] = rollUp(COUNTRY_ID, 'country', 'Tunisia', null, REGIONS.map((r) => r.id), collect(HOUSES), nowMs);

  const snapshot: GridSnapshot = { generatedAt: iso(nowMs), rootId: COUNTRY_ID, nodes, dataset: DEMO_DATASET };
  snapshotCache = { key, incidents, snapshot };
  return snapshot;
}

function pathTo(snapshot: GridSnapshot, nodeId: NodeId): BreadcrumbItem[] {
  const path: BreadcrumbItem[] = [];
  let cursor: GridNode | undefined = snapshot.nodes[nodeId];
  while (cursor !== undefined) {
    path.unshift({ nodeId: cursor.id, name: cursor.name, level: cursor.level });
    cursor = cursor.parentId === null ? undefined : snapshot.nodes[cursor.parentId];
  }
  return path;
}

/* ========================================================================= */
/* Capacity series                                                           */
/* ========================================================================= */

interface Bucket {
  readonly start: number;
  readonly end: number;
}

function capacityBuckets(range: CapacityRange, nowMs: number): Bucket[] {
  const hourNow = startOfLocalHour(nowMs);
  const buckets: Bucket[] = [];
  const p = localParts(nowMs);
  switch (range) {
    case '24h':
    case '7d': {
      const count = range === '24h' ? 24 : 168;
      for (let i = count - 1; i >= 0; i -= 1) {
        const start = hourNow - i * HOUR_MS;
        buckets.push({ start, end: Math.min(start + HOUR_MS, nowMs) });
      }
      break;
    }
    case '30d': {
      const today = startOfLocalDay(nowMs);
      for (let i = 29; i >= 0; i -= 1) {
        const start = today - i * DAY_MS;
        buckets.push({ start, end: Math.min(start + DAY_MS, nowMs) });
      }
      break;
    }
    case '1y': {
      for (let i = 11; i >= 0; i -= 1) {
        const monthIndex = p.month - i;
        const year = p.year + Math.floor(monthIndex / 12);
        const month = ((monthIndex % 12) + 12) % 12;
        const start = localToEpoch(year, month, 1, 0);
        buckets.push({ start, end: Math.min(localToEpoch(year, month + 1, 1, 0), nowMs) });
      }
      break;
    }
    case '10y': {
      for (let i = 9; i >= 0; i -= 1) {
        const year = p.year - i;
        const start = localToEpoch(year, 0, 1, 0);
        buckets.push({ start, end: Math.min(localToEpoch(year + 1, 0, 1, 0), nowMs) });
      }
      break;
    }
  }
  return buckets;
}

function addFlows(a: HourFlows, b: HourFlows): HourFlows {
  return {
    demandKwh: a.demandKwh + b.demandKwh,
    pvKwh: a.pvKwh + b.pvKwh,
    importKwh: a.importKwh + b.importKwh,
    exportKwh: a.exportKwh + b.exportKwh,
  };
}

const ZERO_FLOWS: HourFlows = { demandKwh: 0, pvKwh: 0, importKwh: 0, exportKwh: 0 };

/** Flows of one house over a bucket, choosing hourly or monthly resolution. */
function houseBucketFlows(house: HouseDef, bucket: Bucket, bucketKind: TimeBucket): HourFlows {
  if (bucketKind === 'hour' || bucketKind === 'day') {
    let total = ZERO_FLOWS;
    for (let t = bucket.start; t < bucket.end; t += HOUR_MS) total = addFlows(total, houseHourFlows(house, t));
    return total;
  }
  // month / year: whole past months from the monthly model, current month hourly.
  let total = ZERO_FLOWS;
  let cursor = bucket.start;
  while (cursor < bucket.end) {
    const p = localParts(cursor);
    const monthEnd = localToEpoch(p.year, p.month + 1, 1, 0);
    if (monthEnd <= bucket.end) {
      total = addFlows(total, houseMonthFlows(house, p.year, p.month));
    } else {
      for (let t = cursor; t < bucket.end; t += HOUR_MS) total = addFlows(total, houseHourFlows(house, t));
    }
    cursor = monthEnd;
  }
  return total;
}

const capacityCache = new Map<string, CapacitySeries>();

function buildCapacitySeries(scopeNodeId: NodeId, range: CapacityRange, nowMs: number): CapacitySeries {
  const cacheKey = `${scopeNodeId}|${range}|${startOfLocalHour(nowMs).toString()}`;
  const cached = capacityCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const houses = housesUnder(scopeNodeId);
  const capacityKw = houses.length * CAPACITY_KW_PER_HOUSE;
  const bucketKind = CAPACITY_RANGE_BUCKET[range];
  const effectiveKind: TimeBucket = range === '30d' ? 'day' : bucketKind;
  const measuredFrom = startOfLocalDay(nowMs - MEASURED_WINDOW_DAYS * DAY_MS);

  const points: CapacityPoint[] = capacityBuckets(range, nowMs).map((bucket) => {
    const hours = Math.max(1, Math.ceil((bucket.end - bucket.start) / HOUR_MS));
    let total = ZERO_FLOWS;
    let exporting = 0;
    for (const house of houses) {
      const flows = houseBucketFlows(house, bucket, effectiveKind);
      total = addFlows(total, flows);
      if (flows.exportKwh > 0.01) exporting += 1;
    }
    const netKw = total.importKwh / hours;
    return {
      timestamp: iso(bucket.start),
      gridLoadPct: capacityKw > 0 ? round((netKw / capacityKw) * 100, 1) : null,
      greenProducedKw: round(total.pvKwh / hours, 1),
      surplusExportedKw: round(total.exportKwh / hours, 1),
      netGridConsumptionKw: round(netKw, 1),
      exportingHouses: exporting,
      provenance: bucket.start < measuredFrom ? 'simulated' : 'measured',
    };
  });

  const firstMeasured = points.find((point) => point.provenance === 'measured');
  const series: CapacitySeries = {
    scopeNodeId,
    range,
    bucket: effectiveKind,
    capacityLimitPct: 100,
    points,
    measuredFrom: firstMeasured === undefined ? null : iso(Math.max(measuredFrom, Date.parse(firstMeasured.timestamp))),
  };
  if (capacityCache.size > 40) capacityCache.clear();
  capacityCache.set(cacheKey, series);
  return series;
}

/* ========================================================================= */
/* Client-side computations                                                  */
/* ========================================================================= */

function consumptionSeries(house: HouseDef, view: ConsumptionView, nowMs: number): ConsumptionSeries {
  const today = startOfLocalDay(nowMs);
  const buckets: Bucket[] = [];
  let bucket: TimeBucket = 'day';
  if (view === 'daily') {
    bucket = 'hour';
    for (let h = 0; h < 24; h += 1) buckets.push({ start: today + h * HOUR_MS, end: today + (h + 1) * HOUR_MS });
  } else {
    const days = view === 'weekly' ? 7 : 30;
    for (let i = days - 1; i >= 0; i -= 1) {
      const start = today - i * DAY_MS;
      buckets.push({ start, end: start + DAY_MS });
    }
  }

  const raw = buckets.map((b) => {
    if (b.start >= nowMs) return { start: b.start, kwh: null };
    return { start: b.start, kwh: round(importBetween(house, b.start, Math.min(b.end, nowMs)), 2) };
  });
  const measured = raw.filter((r): r is { start: number; kwh: number } => r.kwh !== null);
  const totalKwh = measured.reduce((sum, r) => sum + r.kwh, 0);
  // Exclude the in-progress bucket from peak detection to avoid partial values.
  const complete = measured.filter((r) => r.start + (bucket === 'hour' ? HOUR_MS : DAY_MS) <= nowMs);
  const peakRaw = complete.reduce<{ start: number; kwh: number } | null>(
    (best, r) => (best === null || r.kwh > best.kwh ? r : best),
    null,
  );

  const points: ConsumptionPoint[] = raw.map((r) => ({
    start: iso(r.start),
    kwh: r.kwh,
    isPeak: peakRaw !== null && r.start === peakRaw.start,
    provenance: 'measured',
  }));
  const peak: PeakCallout | null =
    peakRaw === null || totalKwh <= 0
      ? null
      : {
          start: iso(peakRaw.start),
          bucket,
          kwh: peakRaw.kwh,
          shareOfTotalPct: round((peakRaw.kwh / totalKwh) * 100, 1),
        };

  return {
    houseId: house.id,
    view,
    bucket,
    points,
    totalKwh: measured.length > 0 ? round(totalKwh, 1) : null,
    averageKwh: measured.length > 0 ? round(totalKwh / measured.length, 2) : null,
    peak,
  };
}

/** Annual yield factor and hourly spread for each roof orientation. */
const ORIENTATION_MODEL: Readonly<Record<RoofOrientation, { readonly yield: number; readonly spread: number }>> = {
  south: { yield: 1, spread: 0 },
  south_east_west: { yield: 0.95, spread: 0.2 },
  east_west: { yield: 0.85, spread: 0.5 },
};

const BATTERY_USABLE_SHARE = 0.9;
/** A typical eight-day run: sunny days, then a two-day dull spell (mean yield preserved), so storage meets real gaps. */
const WEATHER_PATTERN: readonly number[] = [1.25, 1.25, 1.25, 1.25, 1.2, 0.95, 0.6, 0.25];
const BATTERY_ONE_WAY_EFFICIENCY = 0.95;
const EVENING_START_HOUR = 18;
const EVENING_END_HOUR = 22;

/** Wider, flatter day curve for east/west roofs (energy preserved). */
function spreadShape(shape: readonly number[], spread: number): number[] {
  return shape.map((value, hour) => {
    if (spread === 0) return value;
    const before = shape[hour - 1] ?? 0;
    const after = shape[hour + 1] ?? 0;
    return value * (1 - spread) + (before + after) * (spread / 2);
  });
}

function solarEstimate(house: HouseDef, input: SolarAdvisorInput, nowMs: number): SolarAdvisorEstimate {
  const year = localParts(nowMs).year;
  const panelCount = Math.round(clamp(input.panelCount, PANEL_COUNT_RANGE.min, PANEL_COUNT_RANGE.max));
  const batteryKwh = Math.round(clamp(input.batteryKwh, BATTERY_SIZE_RANGE_KWH.min, BATTERY_SIZE_RANGE_KWH.max));
  const capacityKwp = (panelCount * input.panelWattage) / 1000;
  const orientation = ORIENTATION_MODEL[input.orientation];
  const usable = input.batteryEnabled ? batteryKwh * BATTERY_USABLE_SHARE : 0;
  let production = 0;
  let direct = 0;
  let fromBattery = 0;
  let exported = 0;
  let imported = 0;
  let eveningDemand = 0;
  let eveningCovered = 0;
  for (let month = 0; month < 12; month += 1) {
    const days = daysInMonth(year, month);
    const shape = spreadShape(pvShapeForMonth(month), orientation.spread);
    const dailyYield = capacityKwp * pvYieldForMonth(month) * house.pvYieldFactor * 0.92 * 0.885 * orientation.yield;
    // The weather run twice: the first settles the battery's charge, the second is counted.
    const weight = days / WEATHER_PATTERN.length;
    let soc = 0;
    for (let index = 0; index < WEATHER_PATTERN.length * 2; index += 1) {
      const count = index >= WEATHER_PATTERN.length;
      const weather = WEATHER_PATTERN[index % WEATHER_PATTERN.length] ?? 1;
      for (let hour = 0; hour < 24; hour += 1) {
        const demand = demandProfileHour(hour) * seasonalDemand(month) * house.demandScale;
        const gen = dailyYield * weather * (shape[hour] ?? 0);
        const used = Math.min(demand, gen);
        const surplus = gen - used;
        const charge = Math.min(surplus * BATTERY_ONE_WAY_EFFICIENCY, usable - soc);
        soc += charge;
        const deficit = demand - used;
        const delivered = Math.min(deficit, soc * BATTERY_ONE_WAY_EFFICIENCY);
        soc -= delivered / BATTERY_ONE_WAY_EFFICIENCY;
        if (!count) continue;
        production += gen * weight;
        direct += used * weight;
        fromBattery += delivered * weight;
        exported += (surplus - charge / BATTERY_ONE_WAY_EFFICIENCY) * weight;
        imported += (deficit - delivered) * weight;
        if (hour >= EVENING_START_HOUR && hour < EVENING_END_HOUR) {
          eveningDemand += demand * weight;
          eveningCovered += (used + delivered) * weight;
        }
      }
    }
  }
  const selfUsed = direct + fromBattery;
  return {
    input: { ...input, panelCount, batteryKwh },
    capacityKwp: round(capacityKwp, 2),
    panelAreaM2: round(panelCount * PANEL_AREA_M2[input.panelWattage], 1),
    annualProductionKwh: Math.round(production),
    directSelfUseKwh: Math.round(direct),
    batteryToHomeKwh: Math.round(fromBattery),
    exportKwh: Math.round(Math.max(0, exported)),
    gridImportKwh: Math.round(imported),
    selfConsumptionPct: production > 0 ? round((selfUsed / production) * 100, 0) : 0,
    eveningCoveragePct: eveningDemand > 0 ? round((eveningCovered / eveningDemand) * 100, 0) : 0,
    co2AvoidedKgPerYear: Math.round(production * GRID_EMISSION_KG_PER_KWH),
    basisAnnualConsumptionKwh: Math.round(houseAnnualDemandKwh(house, year)),
    provenance: 'estimated',
  };
}

const PEAK_WINDOW_START_HOUR = 18;
const PEAK_WINDOW_END_HOUR = 22;

function monthImport(house: HouseDef, year: number, month: number, untilMs: number): number {
  return importBetween(house, localToEpoch(year, month, 1, 0), Math.min(localToEpoch(year, month + 1, 1, 0), untilMs));
}

function monthlyReport(house: HouseDef, nowMs: number): MonthlyEnergyReport {
  const p = localParts(nowMs);
  const reportMonthIndex = p.month - 1;
  const year = p.year + Math.floor(reportMonthIndex / 12);
  const month = ((reportMonthIndex % 12) + 12) % 12;
  const monthStart = localToEpoch(year, month, 1, 0);
  const monthEnd = localToEpoch(year, month + 1, 1, 0);

  let total = 0;
  let peakWindow = 0;
  let nightMin = Number.POSITIVE_INFINITY;
  const dailyTotals: { start: number; kwh: number }[] = [];
  for (let day = monthStart; day < monthEnd; day += DAY_MS) {
    let dayTotal = 0;
    for (let hour = 0; hour < 24; hour += 1) {
      const flows = houseHourFlows(house, day + hour * HOUR_MS);
      dayTotal += flows.importKwh;
      if (hour >= PEAK_WINDOW_START_HOUR && hour < PEAK_WINDOW_END_HOUR) peakWindow += flows.importKwh;
      if (hour >= 2 && hour < 5) nightMin = Math.min(nightMin, flows.importKwh);
    }
    total += dayTotal;
    dailyTotals.push({ start: day, kwh: dayTotal });
  }
  const previousIndex = month - 1;
  const previousYear = year + Math.floor(previousIndex / 12);
  const previousMonth = ((previousIndex % 12) + 12) % 12;
  const previous = monthImport(house, previousYear, previousMonth, nowMs);

  const neighbours = HOUSES.filter((h) => h.neighborhoodId === house.neighborhoodId);
  const neighbourTotals = neighbours.map((h) => monthImport(h, year, month, nowMs));
  const neighbourhoodMedian = median(neighbourTotals);
  const peakShare = total > 0 ? (peakWindow / total) * 100 : 0;

  const peakDay = dailyTotals.reduce<{ start: number; kwh: number } | null>(
    (best, d) => (best === null || d.kwh > best.kwh ? d : best),
    null,
  );

  const trend: MonthlyTrendPoint[] = [];
  for (let i = 5; i >= 0; i -= 1) {
    const idx = month - i;
    const y = year + Math.floor(idx / 12);
    const m = ((idx % 12) + 12) % 12;
    trend.push({
      month: `${y.toString()}-${(m + 1).toString().padStart(2, '0')}`,
      kwh: round(monthImport(house, y, m, nowMs), 1),
      provenance: 'measured',
    });
  }

  const score =
    neighbourhoodMedian === null || neighbourhoodMedian <= 0
      ? null
      : Math.round(clamp(70 + ((neighbourhoodMedian - total) / neighbourhoodMedian) * 60 - (peakShare - 30) * 0.8, 5, 98));

  const change = pctChange(total, previous);
  const tips: EcoTipId[] = [];
  if (peakShare > 28) tips.push('shift_to_off_peak');
  if (nightMin > 0.28) tips.push('reduce_standby');
  if (change !== null && change > 4) tips.push('watch_peak_days');
  if (month >= 5 && month <= 8) tips.push('cooling_setpoint');
  tips.push('water_heater_timer');
  if (!house.isProsumer) tips.push('explore_solar');

  return {
    houseId: house.id,
    month: `${year.toString()}-${(month + 1).toString().padStart(2, '0')}`,
    totalKwh: round(total, 1),
    previousMonthKwh: round(previous, 1),
    changePct: change,
    dailyAverageKwh: round(total / Math.max(1, dailyTotals.length), 2),
    peakDay: peakDay === null ? null : { date: iso(peakDay.start), kwh: round(peakDay.kwh, 1) },
    peakWindowSharePct: round(peakShare, 1),
    neighborhoodMedianKwh: neighbourhoodMedian === null ? null : round(neighbourhoodMedian, 1),
    efficiencyScore: score,
    trend,
    tipIds: tips.slice(0, 4),
    provenance: 'measured',
  };
}

/* ========================================================================= */
/* Requests & decisions                                                      */
/* ========================================================================= */

const HAZARD_WORDS = /(fire|smoke|spark|burn|shock|exposed wire|feu|fum[ée]e|[ée]tincelle|br[uû]l|choc|fil d[ée]nud)/i;

const CATEGORY_BASE_PRIORITY: Readonly<Record<NewClientRequestInput['category'], IncidentPriority>> = {
  power_outage: 'high',
  voltage_fluctuation: 'medium',
  meter_issue: 'low',
  solar_export_issue: 'low',
  safety_hazard: 'critical',
  other: 'low',
};

const HAZARD_FACTOR: LocalizedText = {
  en: 'The description mentions possible signs of danger (such as smoke, sparks or burning).',
  fr: "La description mentionne des signes possibles de danger (fumée, étincelles ou odeur de brûlé).",
};

function bumpPriority(priority: IncidentPriority): IncidentPriority {
  const index = INCIDENT_PRIORITIES.indexOf(priority);
  return INCIDENT_PRIORITIES[Math.min(INCIDENT_PRIORITIES.length - 1, index + 1)] ?? priority;
}

function triage(input: NewClientRequestInput): { priority: IncidentPriority; anomalyType: AnomalyType; hazard: boolean } {
  const hazard = HAZARD_WORDS.test(input.description);
  let priority = CATEGORY_BASE_PRIORITY[input.category];
  if (input.reportedUrgency === 'urgent') priority = bumpPriority(priority);
  if (hazard) priority = 'critical';
  const anomalyType: AnomalyType = input.category === 'safety_hazard' || hazard ? 'safety_hazard' : 'reported_issue';
  return { priority, anomalyType, hazard };
}

function appendAudit(
  draft: DemoDataState,
  actor: DemoUserId,
  action: AuditAction,
  targetType: AuditTargetType,
  targetId: string | null,
  comment: string | null,
  nowMs: number,
): DemoDataState {
  const entry: AuditLogEntry = makeAuditEntry(draft.sequences.audit, nowMs, actor, action, targetType, targetId, comment);
  return {
    ...draft,
    auditLogs: [entry, ...draft.auditLogs],
    sequences: { ...draft.sequences, audit: draft.sequences.audit + 1 },
  };
}

function normaliseComment(comment: string | null): string | null {
  if (comment === null) return null;
  const trimmed = comment.trim();
  return trimmed === '' ? null : trimmed.slice(0, 1000);
}

const ALLOWED_FROM: Readonly<Record<SupervisorDecision['kind'], readonly IncidentStatus[]>> = {
  approve: ['awaiting_decision'],
  dispatch_inspection: ['awaiting_decision', 'approved'],
  reject_override: ['awaiting_decision', 'approved'],
  resolve: ['approved', 'dispatched'],
};

const NEXT_STATUS: Readonly<Record<SupervisorDecision['kind'], IncidentStatus>> = {
  approve: 'approved',
  dispatch_inspection: 'dispatched',
  reject_override: 'rejected',
  resolve: 'resolved',
};

const DECISION_AUDIT: Readonly<Record<SupervisorDecision['kind'], AuditAction>> = {
  approve: 'incident_approved',
  dispatch_inspection: 'incident_dispatched',
  reject_override: 'incident_rejected',
  resolve: 'incident_resolved',
};

function toDecision(input: SupervisorDecisionInput, actor: DemoUserId, nowMs: number): SupervisorDecision {
  const base = { decidedBy: actor, decidedAt: iso(nowMs), verification: 'human_verified' as const };
  switch (input.kind) {
    case 'approve':
      return { ...base, kind: 'approve', comment: normaliseComment(input.comment) };
    case 'dispatch_inspection':
      return { ...base, kind: 'dispatch_inspection', comment: normaliseComment(input.comment) };
    case 'resolve':
      return { ...base, kind: 'resolve', comment: normaliseComment(input.comment) };
    case 'reject_override': {
      const comment = normaliseComment(input.comment);
      if (comment === null) throw new DataServiceError('validation_failed', 'A comment is required to reject the AI proposal.');
      return { ...base, kind: 'reject_override', comment, flagAiPriority: input.flagAiPriority };
    }
  }
}

function applyDecision(
  draft: DemoDataState,
  incident: Incident,
  decision: SupervisorDecision,
  actor: DemoUserId,
  nowMs: number,
  options: { readonly logIncident: boolean; readonly syncRequest: boolean },
): DemoDataState {
  const updated: Incident = {
    ...incident,
    status: NEXT_STATUS[decision.kind],
    updatedAt: decision.decidedAt,
    decisions: [...incident.decisions, decision],
  };
  let next: DemoDataState = {
    ...draft,
    incidents: draft.incidents.map((candidate) => (candidate.id === incident.id ? updated : candidate)),
  };
  if (options.logIncident) {
    next = appendAudit(next, actor, DECISION_AUDIT[decision.kind], 'incident', incident.id, decision.comment, nowMs);
    if (decision.kind === 'reject_override' && decision.flagAiPriority) {
      next = appendAudit(next, actor, 'ai_priority_flagged', 'incident', incident.id, decision.comment, nowMs);
    }
  }
  if (options.syncRequest && incident.linkedRequestId !== null) {
    const status = decision.kind === 'dispatch_inspection' ? 'dispatched' : decision.kind === 'resolve' ? 'resolved' : null;
    if (status !== null) {
      next = {
        ...next,
        requests: next.requests.map((request) =>
          request.id === incident.linkedRequestId && request.status !== 'resolved'
            ? {
                ...request,
                status,
                updatedAt: decision.decidedAt,
                supervisorNote: decision.comment ?? request.supervisorNote,
                handledBy: actor,
              }
            : request,
        ),
      };
    }
  }
  return next;
}

/* ========================================================================= */
/* Platform health                                                           */
/* ========================================================================= */

const SERVICE_PROFILE: Readonly<Record<PlatformServiceId, { latency: readonly [number, number]; degradedChance: number }>> = {
  feeder_service: { latency: [18, 42], degradedChance: 0.04 },
  graph_neo4j: { latency: [24, 70], degradedChance: 0.06 },
  qdrant_cases_index: { latency: [9, 28], degradedChance: 0.05 },
  detector_v4: { latency: [85, 190], degradedChance: 0.1 },
  approvals_engine: { latency: [12, 35], degradedChance: 0.03 },
};

const HEALTH_MESSAGES: Readonly<Record<Exclude<ServiceHealthStatus, 'operational'>, LocalizedText>> = {
  degraded: { en: 'Elevated response times observed.', fr: 'Temps de réponse élevés observés.' },
  down: { en: 'Not responding to health checks.', fr: 'Ne répond pas aux contrôles de santé.' },
};

function serviceHealth(nowMs: number): ServiceHealth[] {
  const tick = Math.floor(nowMs / 15_000);
  const window = Math.floor(nowMs / 120_000);
  return PLATFORM_SERVICE_IDS.map((serviceId) => {
    const profile = SERVICE_PROFILE[serviceId];
    const roll = noise('health', serviceId, window);
    const status: ServiceHealthStatus = roll < 0.01 ? 'down' : roll < profile.degradedChance ? 'degraded' : 'operational';
    const [min, max] = profile.latency;
    const latency = noiseBetween(min, max, 'latency', serviceId, tick) * (status === 'degraded' ? 3.2 : 1);
    return {
      serviceId,
      status,
      latencyP95Ms: status === 'down' ? null : Math.round(latency),
      uptime30dPct: round(noiseBetween(99.6, 99.99, 'uptime', serviceId, Math.floor(nowMs / DAY_MS)), 2),
      lastCheckedAt: iso(tick * 15_000),
      message: status === 'operational' ? null : HEALTH_MESSAGES[status],
      provenance: 'simulated',
    };
  });
}

/* ========================================================================= */
/* Adapter                                                                   */
/* ========================================================================= */

export function createMockAdapter(now: () => number = () => Date.now()): IDataService {
  const listeners = new Set<() => void>();
  useDemoStore.subscribe((state, previous) => {
    if (state.data !== previous.data) listeners.forEach((listener) => listener());
  });

  const commit = (recipe: (draft: DemoDataState) => DemoDataState): void => {
    useDemoStore.getState().commitData(recipe);
  };

  const getIncidentOrThrow = (id: IncidentId): Incident => {
    const incident = data().incidents.find((candidate) => candidate.id === id);
    if (incident === undefined) throw new DataServiceError('not_found', `Unknown incident ${id}`);
    return incident;
  };

  return {
    kind: 'mock',

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async listDemoUsers() {
      return DEMO_USERS;
    },

    async getGridSnapshot() {
      return buildSnapshot(now());
    },

    async searchNodes(query, limit) {
      // Accept readable labels too: "House 3", "Maison 3" and "house_03" all find the same meter.
      const needle = query
        .trim()
        .toLowerCase()
        .replace(/\b(?:house|maison)[\s_]*(\d{1,2})\b/,(_match, digits: string) => `house_${digits.padStart(2, '0')}`);
      if (needle === '') return [];
      const snapshot = buildSnapshot(now());
      const results: NodeSearchResult[] = [];
      for (const node of Object.values(snapshot.nodes)) {
        if (node.level === 'country') continue;
        const meter = node.level === 'house' ? node.telemetry.meterId.toLowerCase() : '';
        const name = node.name.toLowerCase();
        const compact = name.replace(/_/g, ' ');
        if (name.includes(needle) || compact.includes(needle) || meter.includes(needle)) {
          results.push({ nodeId: node.id, name: node.name, level: node.level, state: node.state, path: pathTo(snapshot, node.id) });
        }
      }
      const levelRank: Readonly<Record<string, number>> = { region: 0, neighborhood: 1, house: 2 };
      results.sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(needle) ? 0 : 1;
        const bStarts = b.name.toLowerCase().startsWith(needle) ? 0 : 1;
        return aStarts - bStarts || (levelRank[a.level] ?? 3) - (levelRank[b.level] ?? 3) || a.name.localeCompare(b.name);
      });
      return results.slice(0, Math.max(1, limit));
    },

    async getAreaAggregate(nodeId) {
      if (!isKnownNode(nodeId)) throw new DataServiceError('not_found', `Unknown node ${nodeId}`);
      const snapshot = buildSnapshot(now());
      const houseIds = new Set(housesUnder(nodeId).map((house) => house.id));
      const houseNodes = [...houseIds]
        .map((id) => snapshot.nodes[id])
        .filter((node): node is HouseNode => node !== undefined && node.level === 'house');
      const counts = emptyCounts();
      let load = 0;
      let exporting = 0;
      let green = 0;
      for (const house of houseNodes) {
        counts[house.state] += 1;
        load += house.telemetry.activePowerKw ?? 0;
        if ((house.telemetry.exportPowerKw ?? 0) > 0.01) exporting += 1;
        const def = HOUSE_BY_ID.get(house.id);
        if (def !== undefined && house.state !== 'power_off') green += houseHourFlows(def, startOfLocalHour(now())).pvKwh;
      }
      const capacity = houseNodes.length * CAPACITY_KW_PER_HOUSE;
      const openIncidents = data().incidents.filter(
        (incident) => isActive(incident) && incident.affectedHouseIds.some((id) => houseIds.has(id)),
      ).length;
      const aggregate: AreaAggregate = {
        nodeId,
        houseCount: houseNodes.length,
        stateCounts: counts as NodeStateCounts,
        totalLoadKw: round(load, 1),
        capacityKw: round(capacity, 1),
        loadPct: capacity > 0 ? round((load / capacity) * 100, 1) : null,
        greenGenerationKw: round(green, 1),
        exportingHouses: exporting,
        openIncidents,
        provenance: 'simulated',
      };
      return aggregate;
    },

    async getCapacitySeries(scopeNodeId, range) {
      if (!isKnownNode(scopeNodeId)) throw new DataServiceError('not_found', `Unknown node ${scopeNodeId}`);
      return buildCapacitySeries(scopeNodeId, range, now());
    },

    async getNationalOverview() {
      return getNationalOverviewData();
    },

    async getRegionDetail(regionId) {
      return getRegionDetailData(regionId);
    },

    async getGovernorateDetail(governorateId) {
      const detail = getGovernorateDetailData(governorateId);
      if (detail === null) throw new DataServiceError('not_found', `Unknown governorate ${governorateId}`);
      return detail;
    },

    async getDelegationDetail(delegationId) {
      const detail = getDelegationDetailData(delegationId);
      if (detail === null) throw new DataServiceError('not_found', `Unknown delegation ${delegationId}`);
      return detail;
    },

    async getSectorStreetView(sectorId) {
      const view = getSectorStreetViewData(sectorId);
      if (view === null) throw new DataServiceError('not_found', `Unknown sector ${sectorId}`);
      return view;
    },

    async locateMeterPoint(houseId) {
      const house = requireHouse(houseId);
      const location = locateMeterPointData(house.id, house.neighborhoodId);
      if (location === null) throw new DataServiceError('not_found', `No street view for ${houseId}`);
      return location;
    },

    async getRegionalStatus(regionId) {
      const region = REGION_BY_ID.get(regionId);
      if (region === undefined) throw new DataServiceError('not_found', `Unknown region ${regionId}`);
      const snapshot = buildSnapshot(now());
      const houses = housesUnder(regionId)
        .map((house) => snapshot.nodes[house.id])
        .filter((node): node is GridNode => node !== undefined);
      const off = houses.filter((node) => node.state === 'power_off').length;
      const confirmed = houses.filter((node) => node.state === 'confirmed_fault' || node.state === 'power_off').length;
      const level: RegionalStatus['level'] = off / Math.max(1, houses.length) >= 0.25 ? 'outage' : confirmed > 0 ? 'disturbed' : 'normal';
      return { regionId, regionName: region.name, level, updatedAt: snapshot.generatedAt, provenance: 'simulated' };
    },

    async getClientKpis(houseId) {
      const house = requireHouse(houseId);
      const nowMs = now();
      const dayStart = startOfLocalDay(nowMs);
      const weekStart = dayStart - 6 * DAY_MS;
      const todayKwh = importBetween(house, dayStart, nowMs);
      const yesterdaySameTime = importBetween(house, dayStart - DAY_MS, nowMs - DAY_MS);
      const weekKwh = importBetween(house, weekStart, nowMs);
      const previousWeek = importBetween(house, weekStart - 7 * DAY_MS, nowMs - 7 * DAY_MS);
      const result: ClientKpis = {
        houseId,
        asOf: iso(Math.floor(nowMs / 300_000) * 300_000),
        todayKwh: round(todayKwh, 1),
        weekKwh: round(weekKwh, 1),
        todayVsYesterdayPct: pctChange(todayKwh, yesterdaySameTime),
        weekVsPreviousPct: pctChange(weekKwh, previousWeek),
        provenance: 'measured',
      };
      return result;
    },

    async getConsumptionSeries(houseId, view) {
      return consumptionSeries(requireHouse(houseId), view, now());
    },

    async estimateSolar(houseId, input) {
      return solarEstimate(requireHouse(houseId), input, now());
    },

    async getMonthlyEnergyReport(houseId) {
      return monthlyReport(requireHouse(houseId), now());
    },

    async listClientRequests(filter: ClientRequestFilter) {
      return data()
        .requests.filter((request) => filter.clientUserId === undefined || request.clientUserId === filter.clientUserId)
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async submitClientRequest(actor, input) {
      const user = findDemoUser(actor);
      if (user.houseId === null) throw new DataServiceError('validation_failed', 'Only client accounts can submit requests.');
      const description = input.description.trim();
      if (description.length < 10) throw new DataServiceError('validation_failed', 'Description is too short.');
      const nowMs = now();
      const houseId = user.houseId;
      const created: { value: ClientRequest | null } = { value: null };
      commit((draft) => {
        const requestId = formatRequestId(draft.sequences.request);
        const incidentId = formatIncidentId(draft.sequences.incident);
        const { priority, anomalyType, hazard } = triage({ ...input, description });
        const incident = makeIncident({
          id: incidentId,
          source: 'client_request',
          status: 'awaiting_decision',
          nodeId: houseId,
          affectedHouseIds: [houseId],
          anomalyType,
          priority,
          detectedAtMs: nowMs,
          decisions: [],
          linkedRequestId: requestId,
          scenarioInstanceId: null,
          ...(hazard ? { overrideThirdFactor: HAZARD_FACTOR } : {}),
        });
        const request: ClientRequest = {
          id: requestId,
          clientUserId: actor,
          houseId,
          category: input.category,
          description: description.slice(0, 2000),
          reportedUrgency: input.reportedUrgency,
          status: 'submitted',
          createdAt: iso(nowMs),
          updatedAt: iso(nowMs),
          supervisorNote: null,
          handledBy: null,
          linkedIncidentId: incidentId,
        };
        created.value = request;
        const next: DemoDataState = {
          ...draft,
          requests: [request, ...draft.requests],
          incidents: [incident, ...draft.incidents],
          sequences: { ...draft.sequences, request: draft.sequences.request + 1, incident: draft.sequences.incident + 1 },
        };
        return appendAudit(next, actor, 'client_request_submitted', 'client_request', requestId, null, nowMs);
      });
      if (created.value === null) throw new DataServiceError('unavailable', 'Request could not be stored.');
      return created.value;
    },

    async updateClientRequest(actor, input: RequestUpdateInput) {
      const note = normaliseComment(input.note);
      if (note === null) throw new DataServiceError('validation_failed', 'A note for the client is required.');
      const request = data().requests.find((candidate) => candidate.id === input.requestId);
      if (request === undefined) throw new DataServiceError('not_found', `Unknown request ${input.requestId}`);
      const allowed = input.action === 'dispatch' ? request.status === 'submitted' : request.status !== 'resolved';
      if (!allowed) throw new DataServiceError('invalid_transition', `Cannot ${input.action} a ${request.status} request.`);
      const nowMs = now();
      commit((draft) => {
        let next: DemoDataState = {
          ...draft,
          requests: draft.requests.map((candidate) =>
            candidate.id === request.id
              ? {
                  ...candidate,
                  status: input.action === 'dispatch' ? 'dispatched' : 'resolved',
                  updatedAt: iso(nowMs),
                  supervisorNote: note,
                  handledBy: actor,
                }
              : candidate,
          ),
        };
        const incident = next.incidents.find((candidate) => candidate.id === request.linkedIncidentId);
        if (incident !== undefined) {
          const kind = input.action === 'dispatch' ? 'dispatch_inspection' : 'resolve';
          const allowedFrom: readonly IncidentStatus[] =
            kind === 'resolve' ? ['awaiting_decision', 'approved', 'dispatched'] : ALLOWED_FROM.dispatch_inspection;
          if (allowedFrom.includes(incident.status)) {
            const decision: SupervisorDecision = {
              kind,
              comment: note,
              decidedBy: actor,
              decidedAt: iso(nowMs),
              verification: 'human_verified',
            };
            next = applyDecision(next, incident, decision, actor, nowMs, { logIncident: false, syncRequest: false });
          }
        }
        return appendAudit(
          next,
          actor,
          input.action === 'dispatch' ? 'client_request_dispatched' : 'client_request_resolved',
          'client_request',
          request.id,
          note,
          nowMs,
        );
      });
      const updated = data().requests.find((candidate) => candidate.id === request.id);
      if (updated === undefined) throw new DataServiceError('unavailable', 'Request update was not stored.');
      return updated;
    },

    async listIncidents(filter: IncidentFilter) {
      const query = filter.query?.trim().toLowerCase() ?? '';
      return data()
        .incidents.filter((incident) => {
          if (filter.statuses !== undefined && filter.statuses.length > 0 && !filter.statuses.includes(incident.status)) return false;
          if (filter.priorities !== undefined && filter.priorities.length > 0 && !filter.priorities.includes(incident.ai.priority)) return false;
          if (filter.sources !== undefined && filter.sources.length > 0 && !filter.sources.includes(incident.source)) return false;
          if (filter.regionId !== undefined && incident.regionId !== filter.regionId) return false;
          if (query !== '') {
            const haystack = [
              incident.id,
              incident.location.nodeName,
              incident.location.neighborhoodName ?? '',
              incident.location.regionName,
              incident.ai.headline.en,
              incident.ai.headline.fr,
            ]
              .join(' ')
              .toLowerCase();
            if (!haystack.includes(query)) return false;
          }
          return true;
        })
        .slice()
        .sort((a, b) => b.detectedAt.localeCompare(a.detectedAt));
    },

    async getIncident(id) {
      return getIncidentOrThrow(id);
    },

    async decideIncident(actor, input) {
      const incident = getIncidentOrThrow(input.incidentId);
      if (!ALLOWED_FROM[input.kind].includes(incident.status)) {
        throw new DataServiceError('invalid_transition', `Cannot ${input.kind} an incident that is ${incident.status}.`);
      }
      const nowMs = now();
      const decision = toDecision(input, actor, nowMs);
      commit((draft) => applyDecision(draft, incident, decision, actor, nowMs, { logIncident: true, syncRequest: true }));
      return getIncidentOrThrow(incident.id);
    },

    async getAgentPipelineRun(incidentId): Promise<AgentPipelineRun> {
      const incident = getIncidentOrThrow(incidentId);
      return buildPipelineRun(incident.id, incident.detectedAt);
    },

    async listServiceHealth() {
      return serviceHealth(now());
    },

    async listAuditLogs(filter: AuditLogFilter) {
      const query = filter.query?.trim().toLowerCase() ?? '';
      const from = filter.from === undefined ? null : Date.parse(filter.from);
      const to = filter.to === undefined ? null : Date.parse(filter.to);
      return data().auditLogs.filter((entry) => {
        if (filter.roles !== undefined && filter.roles.length > 0 && !filter.roles.includes(entry.actorRole)) return false;
        if (filter.actions !== undefined && filter.actions.length > 0 && !filter.actions.includes(entry.action)) return false;
        const ts = Date.parse(entry.timestamp);
        if (from !== null && !Number.isNaN(from) && ts < from) return false;
        if (to !== null && !Number.isNaN(to) && ts > to) return false;
        if (query !== '') {
          const haystack = [entry.id, entry.actorName, entry.action, entry.targetId ?? '', entry.comment ?? ''].join(' ').toLowerCase();
          if (!haystack.includes(query)) return false;
        }
        return true;
      });
    },

    async getCsvTemplate() {
      return buildCsvTemplate(now());
    },

    async validateCsv(fileName, fileSizeBytes, content) {
      return validateCsvContent(fileName, fileSizeBytes, content, now());
    },

    async importCsv(actor, report: CsvValidationReport) {
      if (!report.isImportable || report.accepted.length === 0) {
        throw new DataServiceError('validation_failed', 'Nothing to import: no valid rows.');
      }
      const nowMs = now();
      const created: { value: ImportedDataset | null } = { value: null };
      commit((draft) => {
        const dataset: ImportedDataset = {
          id: formatDatasetId(draft.sequences.dataset),
          fileName: report.fileName,
          importedAt: iso(nowMs),
          importedBy: actor,
          rows: report.accepted,
          rejectedCount: report.rejected.length,
          provenance: 'simulated',
        };
        created.value = dataset;
        const next: DemoDataState = {
          ...draft,
          importedDatasets: [dataset, ...draft.importedDatasets],
          sequences: { ...draft.sequences, dataset: draft.sequences.dataset + 1 },
        };
        return appendAudit(
          next,
          actor,
          'csv_imported',
          'dataset',
          dataset.id,
          `${report.fileName}: ${report.accepted.length.toString()} accepted / ${report.rejected.length.toString()} rejected`,
          nowMs,
        );
      });
      if (created.value === null) throw new DataServiceError('unavailable', 'Import was not stored.');
      return created.value;
    },

    async listImportedDatasets() {
      return data().importedDatasets;
    },

    async listFaultScenarios() {
      return SCENARIOS.map(({ affectedHouseIds: _ignored, ...scenario }) => scenario);
    },

    async triggerFaultScenario(actor, scenarioId: FaultScenarioId) {
      const scenario = findScenario(scenarioId);
      if (scenario === undefined) throw new DataServiceError('not_found', `Unknown scenario ${scenarioId}`);
      const nowMs = now();
      const created: { value: TriggeredScenario | null } = { value: null };
      commit((draft) => {
        const incidentId = formatIncidentId(draft.sequences.incident);
        const instanceId = formatScenarioInstanceId(draft.sequences.scenario);
        const incident = makeIncident({
          id: incidentId,
          source: 'simulated_scenario',
          status: 'awaiting_decision',
          nodeId: scenario.targetNodeId,
          affectedHouseIds: scenario.affectedHouseIds,
          anomalyType: scenario.anomalyType,
          priority: scenario.expectedPriority,
          detectedAtMs: nowMs,
          decisions: [],
          linkedRequestId: null,
          scenarioInstanceId: instanceId,
        });
        const triggered: TriggeredScenario = {
          instanceId,
          scenarioId,
          triggeredAt: iso(nowMs),
          triggeredBy: actor,
          incidentId,
          affectedNodeIds: scenario.affectedHouseIds,
        };
        created.value = triggered;
        const next: DemoDataState = {
          ...draft,
          incidents: [incident, ...draft.incidents],
          triggeredScenarios: [triggered, ...draft.triggeredScenarios],
          sequences: { ...draft.sequences, incident: draft.sequences.incident + 1, scenario: draft.sequences.scenario + 1 },
        };
        return appendAudit(next, actor, 'scenario_triggered', 'incident', incidentId, scenario.name.en, nowMs);
      });
      if (created.value === null) throw new DataServiceError('unavailable', 'Scenario was not stored.');
      return created.value;
    },

    async listTriggeredScenarios() {
      return data().triggeredScenarios;
    },

    async resetDemoData(actor) {
      const nowMs = now();
      const baseline = createBaselineData(nowMs);
      commit(() => appendAudit(baseline, actor, 'demo_reset', 'system', null, null, nowMs));
    },
  };
}

