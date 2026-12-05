/**
 * Client-side analysis of a whole-house consumption series.
 * Everything here is derived from measured buckets only (no hidden data).
 */
import type { ConsumptionPoint, TimeBucket } from '@/types';

const BUCKET_MS: Readonly<Record<TimeBucket, number>> = { hour: 3_600_000, day: 86_400_000, month: 2_592_000_000, year: 31_536_000_000 };

/** The bucket that contains "now" is still filling up: never call it unusual. */
export function isIncomplete(point: ConsumptionPoint, bucket: TimeBucket, nowMs: number): boolean {
  const start = Date.parse(point.start);
  return nowMs >= start && nowMs - start < BUCKET_MS[bucket];
}

/** Complete, measured buckets only. */
export function completePoints(points: readonly ConsumptionPoint[], bucket: TimeBucket, nowMs: number): ConsumptionPoint[] {
  return points.filter((point) => point.kwh !== null && !isIncomplete(point, bucket, nowMs));
}

export interface SeriesStats {
  readonly mean: number;
  readonly std: number;
  readonly measuredCount: number;
}

export function seriesStats(points: readonly ConsumptionPoint[]): SeriesStats | null {
  const values = points.map((point) => point.kwh).filter((value): value is number => value !== null);
  if (values.length < 3) return null;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return { mean, std: Math.sqrt(variance), measuredCount: values.length };
}

export type Variation = 'high' | 'low' | null;

/** Flags a bucket more than 1.5 standard deviations away from the period mean. */
export function variationOf(kwh: number | null, stats: SeriesStats | null): Variation {
  if (kwh === null || stats === null || stats.std === 0) return null;
  const z = (kwh - stats.mean) / stats.std;
  if (z >= 1.5) return 'high';
  if (z <= -1.5) return 'low';
  return null;
}

export function sumKwh(points: readonly ConsumptionPoint[]): number | null {
  const values = points.map((point) => point.kwh).filter((value): value is number => value !== null);
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0);
}

export function percentChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return ((current - previous) / previous) * 100;
}
