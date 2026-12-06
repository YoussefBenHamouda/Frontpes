/**
 * Interactive whole-house timeline (Recharts).
 * - hourly buckets: area line; daily buckets (7/30 days): one bar per day on a
 *   zero-based scale, with today's still-running total drawn as a faint bar
 * - hover for exact values, peak + unusual-variation markers
 * - optional previous-period overlay
 * - full mode: drag across the plot to zoom, Brush to select a range, reset
 */
import { MOBILE_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { effectiveProvenance } from '@/lib/provenance';
import { useId, useMemo, useState, type ReactElement } from 'react';
import {
  Area,
  Bar,
  Brush,
  Cell,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ConsumptionSeries, Provenance } from '@/types';
import { useT } from '@/i18n/useT';
import {
  AXIS_TICK,
  CHART_COLORS,
  ChartDataTable,
  ChartTooltipCard,
  TooltipRow,
  tooltipDatum,
  type TooltipLikeProps,
} from '@/components/charts/chartKit';
import { completePoints, isIncomplete, seriesStats, variationOf, type Variation } from './analysis';

export interface TimelineDatum {
  readonly index: number;
  readonly start: string;
  readonly kwh: number | null;
  readonly previous: number | null;
  readonly isPeak: boolean;
  /** The bucket is still being measured (e.g. today in the 7-day view). */
  readonly partial: boolean;
  /** Complete buckets only (drawn as the hourly line). */
  readonly settled: number | null;
  /** The running total of the bucket still being measured (drawn as an open marker, not joined to the line). */
  readonly running: number | null;
  /** Dashed link from the last complete hour to the running hour (drawn so the marker sits at the end of the line). */
  readonly bridge: number | null;
  readonly variation: Variation;
  readonly provenance: Provenance;
}

function isDatum(value: unknown): value is TimelineDatum {
  return typeof value === 'object' && value !== null && 'start' in value && 'kwh' in value && 'variation' in value;
}

export interface TimelineRange {
  readonly startIndex: number;
  readonly endIndex: number;
}

interface TimelineChartProps {
  readonly series: ConsumptionSeries;
  /** Values of the previous period aligned by position (same length), or null. */
  readonly previous?: readonly (number | null)[] | null;
  readonly height?: number;
  readonly compact?: boolean;
  readonly range?: TimelineRange | null;
  readonly onRangeChange?: (range: TimelineRange | null) => void;
}

export function buildTimeline(series: ConsumptionSeries, previous: readonly (number | null)[] | null | undefined): TimelineDatum[] {
  const now = Date.now();
  const stats = seriesStats(completePoints(series.points, series.bucket, now));
  const datums: TimelineDatum[] = series.points.map((point, index) => ({
    index,
    start: point.start,
    kwh: point.kwh,
    previous: previous?.[index] ?? null,
    isPeak: point.isPeak,
    partial: point.kwh !== null && isIncomplete(point, series.bucket, now),
    settled: point.kwh !== null && isIncomplete(point, series.bucket, now) ? null : point.kwh,
    running: point.kwh !== null && isIncomplete(point, series.bucket, now) ? point.kwh : null,
    bridge: null,
    variation: point.isPeak || isIncomplete(point, series.bucket, now) ? null : variationOf(point.kwh, stats),
    provenance: point.provenance,
  }));
  // Link the last complete hour to the running hour so the open marker ends the line instead of floating.
  const runningAt = datums.findIndex((datum) => datum.running !== null);
  if (runningAt > 0) {
    const before = datums[runningAt - 1];
    const at = datums[runningAt];
    if (before !== undefined && at !== undefined && before.settled !== null) {
      datums[runningAt - 1] = { ...before, bridge: before.settled };
      datums[runningAt] = { ...at, bridge: at.running };
    }
  }
  return datums;
}

export function TimelineChart({ series, previous = null, height = 300, compact = false, range = null, onRangeChange }: TimelineChartProps) {
  const { t, fmt } = useT();
  const gradientId = useId().replace(/:/g, '');
  const data = useMemo(() => buildTimeline(series, previous), [series, previous]);
  const [drag, setDrag] = useState<{ readonly from: number; readonly to: number } | null>(null);
  const hourly = series.bucket === 'hour';
  const hasRunning = data.some((datum) => datum.running !== null);

  const formatTick = (iso: string): string => (hourly ? fmt.hour(iso) : series.view === 'weekly' ? fmt.weekday(iso) : fmt.dayMonth(iso));
  const formatTitle = (iso: string): string => (hourly ? `${fmt.dayMonth(iso)} · ${fmt.hour(iso)}` : fmt.date(iso));
  const maxValue = data.reduce((highest, datum) => Math.max(highest, datum.kwh ?? 0, datum.previous ?? 0), 0);
  // Small totals (e.g. just after midnight) need extra decimals so axis ticks stay distinct.
  const tickDecimals = maxValue < 1 ? 2 : maxValue < 10 ? 1 : 0;
  const kwhText = (value: number | null) => (value === null ? t('common.notYetMeasured') : t('unit.kwhValue', { value: fmt.number(value, 2) }));

  const renderTooltip = (props: TooltipLikeProps) => {
    const datum = tooltipDatum(props, isDatum);
    if (datum === null) return null;
    return (
      <ChartTooltipCard title={formatTitle(datum.start)}>
        <TooltipRow swatch={datum.isPeak ? CHART_COLORS.peak : CHART_COLORS.load} label={t('consumption.energy')} value={kwhText(datum.kwh)} />
        {previous !== null && <TooltipRow swatch={CHART_COLORS.previous} label={t('timeline.previousPeriod')} value={kwhText(datum.previous)} />}
        {datum.partial && <p className="text-ink-muted">{hourly ? `${t('timeline.hourInProgress')} · ${t('heatmap.soFar')}` : t('heatmap.soFar')}</p>}
        {datum.isPeak && <p className="font-medium text-warning-ink">{t('consumption.peakMarker')}</p>}
        {datum.variation !== null && <p className="font-medium text-ink">{t(`timeline.variation.${datum.variation}`)}</p>}
        <p className="pt-0.5 text-xs text-ink-subtle">{t(`provenance.${effectiveProvenance(datum.provenance)}`)}</p>
      </ChartTooltipCard>
    );
  };

  const renderDot = (props: unknown): ReactElement<SVGElement> => {
    const candidate = props as { cx?: number; cy?: number; payload?: unknown; index?: number };
    const key = `dot-${String(candidate.index ?? 0)}`;
    if (typeof candidate.cx !== 'number' || typeof candidate.cy !== 'number' || !isDatum(candidate.payload)) return <g key={key} />;
    const datum = candidate.payload;
    if (datum.isPeak) {
      return (
        <g key={key}>
          <circle cx={candidate.cx} cy={candidate.cy} r={7} fill={CHART_COLORS.peak} fillOpacity={0.18} />
          <circle cx={candidate.cx} cy={candidate.cy} r={3.5} fill={CHART_COLORS.peak} stroke="var(--surface)" strokeWidth={1.5} />
        </g>
      );
    }
    if (datum.variation !== null && !compact) {
      return <circle key={key} cx={candidate.cx} cy={candidate.cy} r={3.5} fill="var(--surface)" stroke={CHART_COLORS.load} strokeWidth={1.5} strokeDasharray="2 1.5" />;
    }
    return <g key={key} />;
  };

  /** Open dashed marker for the hour still being measured: a few minutes of data must not read as a drop. */
  const renderRunningDot = (props: unknown): ReactElement<SVGElement> => {
    const candidate = props as { cx?: number; cy?: number; index?: number };
    const key = `running-${String(candidate.index ?? 0)}`;
    if (typeof candidate.cx !== 'number' || typeof candidate.cy !== 'number') return <g key={key} />;
    return (
      <g key={key}>
        <circle cx={candidate.cx} cy={candidate.cy} r={7} fill={CHART_COLORS.load} fillOpacity={0.16} />
        <circle cx={candidate.cx} cy={candidate.cy} r={4} fill={CHART_COLORS.load} stroke="var(--surface)" strokeWidth={1.5} />
      </g>
    );
  };

  const interactive = !compact && onRangeChange !== undefined;
  // The Brush travellers are 10 px wide and cannot meet the 44 px touch target, so phones drag-zoom the plot instead.
  const mobile = useMediaQuery(MOBILE_QUERY);
  const lastIndex = Math.max(0, data.length - 1);
  const startIndex = range?.startIndex ?? 0;
  const endIndex = range?.endIndex ?? lastIndex;

  const finishDrag = () => {
    if (drag !== null && onRangeChange !== undefined) {
      const from = Math.min(drag.from, drag.to);
      const to = Math.max(drag.from, drag.to);
      if (to - from >= 1) onRangeChange({ startIndex: from, endIndex: to });
    }
    setDrag(null);
  };

  return (
    <figure>
      <div style={{ height }} className={interactive ? 'w-full cursor-crosshair select-none' : 'w-full'}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 10, right: compact ? 4 : 8, bottom: 0, left: (compact ? -18 : -8) + (tickDecimals >= 2 ? 10 : 0) }}
            onMouseDown={interactive ? (state) => {
              const index = state.activeTooltipIndex;
              if (typeof index === 'number') setDrag({ from: index, to: index });
            } : undefined}
            onMouseMove={interactive ? (state) => {
              const index = state.activeTooltipIndex;
              if (drag !== null && typeof index === 'number') setDrag({ from: drag.from, to: index });
            } : undefined}
            onMouseUp={interactive ? finishDrag : undefined}
            onMouseLeave={interactive ? () => setDrag(null) : undefined}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CHART_COLORS.load} stopOpacity={0.3} />
                <stop offset="100%" stopColor={CHART_COLORS.load} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
            <XAxis
              dataKey="start"
              tickFormatter={formatTick}
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              minTickGap={compact ? 28 : 18}
            />
            <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={48} domain={[0, 'auto']} tickFormatter={(value: number) => fmt.number(value, tickDecimals)} />
            <Tooltip
              cursor={hourly ? { stroke: CHART_COLORS.axis, strokeDasharray: '3 3' } : { fill: CHART_COLORS.selection }}
              content={renderTooltip}
              isAnimationActive={false}
            />
            {previous !== null && (
              <Line type="monotone" dataKey="previous" stroke={CHART_COLORS.previous} strokeWidth={1.5} strokeDasharray="4 4" dot={false} activeDot={false} isAnimationActive={false} connectNulls={false} />
            )}
            {hourly ? (
              <Area
                type="monotone"
                dataKey="settled"
                stroke={CHART_COLORS.load}
                strokeWidth={2.25}
                fill={`url(#${gradientId})`}
                dot={renderDot}
                activeDot={{ r: 4.5, fill: CHART_COLORS.load, stroke: 'var(--surface)', strokeWidth: 2 }}
                isAnimationActive={false}
                connectNulls={false}
              />
            ) : null}
            {hourly && hasRunning && <Line dataKey="bridge" stroke={CHART_COLORS.load} strokeWidth={2.25} strokeDasharray="3 3" dot={false} activeDot={false} legendType="none" isAnimationActive={false} connectNulls />}
            {hourly && <Line dataKey="running" stroke="none" dot={renderRunningDot} activeDot={false} legendType="none" isAnimationActive={false} />}
            {hourly ? null : (
              <Bar dataKey="kwh" radius={[4, 4, 0, 0]} maxBarSize={compact ? 22 : 34} isAnimationActive={false}>
                {data.map((datum) => (
                  <Cell
                    key={datum.start}
                    fill={datum.isPeak ? CHART_COLORS.peak : CHART_COLORS.load}
                    fillOpacity={datum.partial ? 0.3 : datum.isPeak ? 0.95 : 0.82}
                    stroke={datum.partial ? CHART_COLORS.load : 'none'}
                    strokeDasharray={datum.partial ? '3 3' : undefined}
                  />
                ))}
              </Bar>
            )}
            {drag !== null && drag.from !== drag.to && (
              <ReferenceArea
                x1={data[Math.min(drag.from, drag.to)]?.start}
                x2={data[Math.max(drag.from, drag.to)]?.start}
                fill={CHART_COLORS.selection}
                stroke={CHART_COLORS.load}
                strokeOpacity={0.4}
              />
            )}
            {interactive && data.length > 8 && !mobile && (
              <Brush
                dataKey="start"
                height={26}
                travellerWidth={10}
                stroke={CHART_COLORS.axis}
                fill="var(--surface-muted)"
                tickFormatter={formatTick}
                startIndex={startIndex}
                endIndex={endIndex}
                onChange={(next) => {
                  const from = next.startIndex ?? 0;
                  const to = next.endIndex ?? lastIndex;
                  onRangeChange?.(from === 0 && to === lastIndex ? null : { startIndex: from, endIndex: to });
                }}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {hourly && hasRunning && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-muted">
          <span aria-hidden="true" className="inline-block size-2.5 rounded-full bg-chart-load ring-2 ring-chart-load/20" />
          {t('timeline.hourInProgress')}
        </p>
      )}
      <ChartDataTable
        caption={t('consumption.tableCaption')}
        headers={[t('consumption.period'), t('consumption.energy')]}
        rows={data.map((datum) => [formatTitle(datum.start), kwhText(datum.kwh)])}
      />
    </figure>
  );
}
