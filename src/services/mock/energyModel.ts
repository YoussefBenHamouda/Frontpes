/**
 * Deterministic whole-house energy model (Tunisia, Africa/Tunis = UTC+1, no DST).
 * ---------------------------------------------------------------------------
 * Produces hourly import/export at the meter only. There is deliberately no
 * room- or appliance-level breakdown anywhere in this model.
 */
import type { AnomalyType, NodeState } from '@/types';
import type { HouseDef } from './topology';
import { clamp, noise, noiseBetween, round } from './random';

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const TUNIS_OFFSET_MS = HOUR_MS;
export const BASE_YEAR = 2026;

/** Typical household import by local hour (kWh), ≈ 14 kWh/day before scaling. */
const DAILY_PROFILE_KWH: readonly number[] = [
  0.38, 0.32, 0.29, 0.28, 0.29, 0.34, 0.5, 0.68, 0.66, 0.56, 0.52, 0.54, 0.6, 0.62, 0.6, 0.57, 0.6, 0.76, 1.0, 1.2,
  1.25, 1.1, 0.84, 0.56,
];
const DAILY_PROFILE_TOTAL = DAILY_PROFILE_KWH.reduce((sum, value) => sum + value, 0);

/** Seasonal demand multiplier by month (summer cooling peak, mild winter heating). */
const SEASONAL_DEMAND: readonly number[] = [1.08, 1.02, 0.92, 0.85, 0.9, 1.05, 1.3, 1.35, 1.1, 0.9, 0.92, 1.05];

/** PV yield in Tunisia, kWh per kWp per day, by month (indicative). */
const PV_YIELD_KWH_PER_KWP_DAY: readonly number[] = [3.1, 3.7, 4.5, 5.0, 5.5, 5.9, 6.0, 5.7, 4.9, 4.0, 3.2, 2.8];

/** Grid emission factor used for CO₂ estimates (kg CO₂ / kWh, gas-dominated mix, indicative). */
export const GRID_EMISSION_KG_PER_KWH = 0.46;

export interface LocalParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
}

export function localParts(epochMs: number): LocalParts {
  const shifted = new Date(epochMs + TUNIS_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
  };
}

/** Epoch ms of a local (Tunis) wall-clock time. */
export function localToEpoch(year: number, month: number, day: number, hour: number): number {
  return Date.UTC(year, month, day, hour) - TUNIS_OFFSET_MS;
}

export function startOfLocalHour(epochMs: number): number {
  const p = localParts(epochMs);
  return localToEpoch(p.year, p.month, p.day, p.hour);
}

export function startOfLocalDay(epochMs: number): number {
  const p = localParts(epochMs);
  return localToEpoch(p.year, p.month, p.day, 0);
}

export function startOfLocalMonth(epochMs: number): number {
  const p = localParts(epochMs);
  return localToEpoch(p.year, p.month, 1, 0);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/** Normalised PV output shape for a month (24 weights summing to 1). */
const PV_SHAPE_BY_MONTH: readonly (readonly number[])[] = Array.from({ length: 12 }, (_, month) => {
  const dayLength = 12 + 2.3 * Math.cos((2 * Math.PI * (month - 5.5)) / 12);
  const solarNoon = 12.4;
  const sunrise = solarNoon - dayLength / 2;
  const raw = Array.from({ length: 24 }, (__, hour) => {
    const t = hour + 0.5 - sunrise;
    return t <= 0 || t >= dayLength ? 0 : Math.sin((Math.PI * t) / dayLength) ** 1.3;
  });
  const total = raw.reduce((sum, value) => sum + value, 0);
  return raw.map((value) => value / total);
});

function demandGrowth(year: number): number {
  return 1.022 ** (year - BASE_YEAR);
}

/** Year the house's PV system was commissioned (2017–2025). */
export function pvCommissionYear(house: HouseDef): number {
  return 2017 + Math.floor(noise('pv-year', house.index) * 9);
}

function pvActiveKwp(house: HouseDef, year: number): number {
  if (!house.isProsumer || house.installedPvKwp === null) return 0;
  return year >= pvCommissionYear(house) ? house.installedPvKwp : 0;
}

function dayKey(epochMs: number): string {
  const p = localParts(epochMs);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Hourly flows at one meter. All values in kWh for the hour (= average kW). */
export interface HourFlows {
  readonly demandKwh: number;
  readonly pvKwh: number;
  readonly importKwh: number;
  readonly exportKwh: number;
}

interface HourContext {
  readonly p: LocalParts;
  readonly day: string;
  readonly clearness: number;
}

/** Calendar and weather of one hour, shared by every house (memoised: grid-wide series reuse it). */
const hourContextCache = new Map<number, HourContext>();

function hourContext(hourStartMs: number): HourContext {
  const cached = hourContextCache.get(hourStartMs);
  if (cached !== undefined) return cached;
  const day = dayKey(hourStartMs);
  const context: HourContext = { p: localParts(hourStartMs), day, clearness: noiseBetween(0.72, 1.05, 'clouds', day) };
  if (hourContextCache.size > 20_000) hourContextCache.clear();
  hourContextCache.set(hourStartMs, context);
  return context;
}

const dayMoodCache = new Map<number, number>();

/** Day-to-day variation of one household (memoised per house and local day). */
function houseDayMood(house: HouseDef, hourStartMs: number, day: string): number {
  const key = house.index * 1_000_000 + Math.floor((hourStartMs + TUNIS_OFFSET_MS) / DAY_MS);
  const cached = dayMoodCache.get(key);
  if (cached !== undefined) return cached;
  const mood = noiseBetween(0.9, 1.1, 'day-mood', house.index, day);
  if (dayMoodCache.size > 200_000) dayMoodCache.clear();
  dayMoodCache.set(key, mood);
  return mood;
}

export function houseHourFlows(house: HouseDef, hourStartMs: number): HourFlows {
  const { p, day, clearness } = hourContext(hourStartMs);
  const profile = DAILY_PROFILE_KWH[p.hour] ?? 0.5;
  const seasonal = SEASONAL_DEMAND[p.month] ?? 1;
  const jitter = noiseBetween(0.82, 1.18, 'demand', house.index, hourStartMs);
  const dayMood = houseDayMood(house, hourStartMs, day);
  const demandKwh = profile * seasonal * house.demandScale * jitter * dayMood * demandGrowth(p.year);

  const kwp = pvActiveKwp(house, p.year);
  let pvKwh = 0;
  if (kwp > 0) {
    const shape = PV_SHAPE_BY_MONTH[p.month]?.[p.hour] ?? 0;
    pvKwh = kwp * (PV_YIELD_KWH_PER_KWP_DAY[p.month] ?? 4.5) * house.pvYieldFactor * 0.92 * shape * clearness;
  }

  const selfUsed = Math.min(demandKwh, pvKwh);
  return {
    demandKwh,
    pvKwh,
    importKwh: demandKwh - selfUsed,
    exportKwh: pvKwh - selfUsed,
  };
}

/** Sum of hourly flows over [startMs, endMs) at hour resolution. */
export function houseFlowsBetween(house: HouseDef, startMs: number, endMs: number): HourFlows {
  let demandKwh = 0;
  let pvKwh = 0;
  let importKwh = 0;
  let exportKwh = 0;
  for (let t = startOfLocalHour(startMs); t < endMs; t += HOUR_MS) {
    const f = houseHourFlows(house, t);
    demandKwh += f.demandKwh;
    pvKwh += f.pvKwh;
    importKwh += f.importKwh;
    exportKwh += f.exportKwh;
  }
  return { demandKwh, pvKwh, importKwh, exportKwh };
}

const monthlyCache = new Map<string, HourFlows>();

/**
 * Monthly flows from a representative day (no noise) × days in month.
 * Used for 1y / 10y aggregation where hourly simulation would be wasteful.
 */
export function houseMonthFlows(house: HouseDef, year: number, month: number): HourFlows {
  const key = `${house.index}|${year}|${month}`;
  const cached = monthlyCache.get(key);
  if (cached !== undefined) return cached;

  const days = daysInMonth(year, month);
  const seasonal = SEASONAL_DEMAND[month] ?? 1;
  const kwp = pvActiveKwp(house, year);
  const yieldDay = (PV_YIELD_KWH_PER_KWP_DAY[month] ?? 4.5) * house.pvYieldFactor * 0.92 * 0.885;
  let demandKwh = 0;
  let pvKwh = 0;
  let importKwh = 0;
  let exportKwh = 0;
  for (let hour = 0; hour < 24; hour += 1) {
    const d = (DAILY_PROFILE_KWH[hour] ?? 0.5) * seasonal * house.demandScale * demandGrowth(year);
    const g = kwp * yieldDay * (PV_SHAPE_BY_MONTH[month]?.[hour] ?? 0);
    const self = Math.min(d, g);
    demandKwh += d;
    pvKwh += g;
    importKwh += d - self;
    exportKwh += g - self;
  }
  const result: HourFlows = {
    demandKwh: demandKwh * days,
    pvKwh: pvKwh * days,
    importKwh: importKwh * days,
    exportKwh: exportKwh * days,
  };
  monthlyCache.set(key, result);
  return result;
}

/** Typical annual consumption of a house, used as the solar-advisor basis. */
export function houseAnnualDemandKwh(house: HouseDef, year: number): number {
  let total = 0;
  for (let month = 0; month < 12; month += 1) {
    total += houseMonthFlows(house, year, month).demandKwh;
  }
  return total;
}

export function averageDailyProfileKwh(): number {
  return DAILY_PROFILE_TOTAL;
}

export function pvYieldForMonth(month: number): number {
  return PV_YIELD_KWH_PER_KWP_DAY[month] ?? 4.5;
}

export function pvShapeForMonth(month: number): readonly number[] {
  return PV_SHAPE_BY_MONTH[month] ?? [];
}

export function demandProfileHour(hour: number): number {
  return DAILY_PROFILE_KWH[hour] ?? 0.5;
}

export function seasonalDemand(month: number): number {
  return SEASONAL_DEMAND[month] ?? 1;
}

/* ------------------------------------------------------------------------- */
/* Live meter telemetry                                                      */
/* ------------------------------------------------------------------------- */

export interface MeterCondition {
  readonly state: NodeState;
  readonly anomalyType: AnomalyType | null;
}

export interface MeterReadingNow {
  readonly activePowerKw: number;
  readonly exportPowerKw: number;
  readonly voltageV: number;
}

/** Instantaneous meter values for the current 5-minute slot. */
export function meterReadingNow(house: HouseDef, nowMs: number, condition: MeterCondition): MeterReadingNow {
  if (condition.state === 'power_off') {
    return { activePowerKw: 0, exportPowerKw: 0, voltageV: 0 };
  }
  const slot = Math.floor(nowMs / 300_000);
  const flows = houseHourFlows(house, startOfLocalHour(nowMs));
  const wobble = noiseBetween(0.9, 1.1, 'slot', house.index, slot);
  let activePowerKw = flows.importKwh * wobble;
  let voltageV = noiseBetween(226, 236, 'voltage', house.index, slot);

  switch (condition.anomalyType) {
    case 'voltage_sag':
      voltageV = noiseBetween(188, 199, 'sag', house.index, slot);
      break;
    case 'voltage_swell':
      voltageV = noiseBetween(251, 258, 'swell', house.index, slot);
      break;
    case 'overload':
    case 'consumption_spike':
      if (condition.state !== 'normal') activePowerKw = clamp(activePowerKw * 3.4 + 2.1, 0, 12);
      break;
    default:
      break;
  }
  return {
    activePowerKw: round(activePowerKw, 2),
    exportPowerKw: round(flows.exportKwh * wobble, 2),
    voltageV: round(voltageV, 1),
  };
}
