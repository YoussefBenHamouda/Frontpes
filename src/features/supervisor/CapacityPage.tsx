import { effectiveProvenance } from '@/lib/provenance';
import { useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FlaskConical, Gauge, Leaf, Sun, type LucideIcon } from 'lucide-react';
import type { CapacityPoint, CapacityRange, CapacitySeries, CapacitySeriesKey, GridSnapshot, NodeId, Provenance } from '@/types';
import { CAPACITY_RANGES, CAPACITY_SERIES_KEYS } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { ProvenanceBadge } from '@/components/ui/Badges';
import { Card, PageHeader } from '@/components/ui/Card';
import { InlineAlert, QueryBoundary } from '@/components/ui/Feedback';
import { Field, Segmented, Select } from '@/components/ui/Form';
import {
  AXIS_TICK,
  CHART_COLORS,
  ChartDataTable,
  ChartTooltipCard,
  TooltipRow,
  tooltipDatum,
  type TooltipLikeProps,
} from '@/components/charts/chartKit';

interface SeriesStyle {
  readonly color: string;
  readonly dash?: string;
  /** Non-colour cue shown in the toggle chip. */
  readonly pattern: 'solid' | 'area' | 'dashed' | 'dotted';
}

const SERIES_STYLE: Readonly<Record<CapacitySeriesKey, SeriesStyle>> = {
  gridLoadPct: { color: CHART_COLORS.load, pattern: 'solid' },
  greenProducedKw: { color: CHART_COLORS.green, pattern: 'area' },
  surplusExportedKw: { color: CHART_COLORS.surplus, dash: '6 4', pattern: 'dashed' },
  netGridConsumptionKw: { color: CHART_COLORS.net, dash: '2 4', pattern: 'dotted' },
};

interface Datum {
  readonly timestamp: string;
  readonly gridLoadPct: number | null;
  readonly greenProducedKw: number | null;
  readonly surplusExportedKw: number | null;
  readonly netGridConsumptionKw: number | null;
  readonly exportingHouses: number | null;
  readonly provenance: Provenance;
}

function isDatum(value: unknown): value is Datum {
  return typeof value === 'object' && value !== null && 'timestamp' in value && 'gridLoadPct' in value;
}

function scopeOptions(snapshot: GridSnapshot): { value: NodeId; label: string; level: string }[] {
  const root = snapshot.nodes[snapshot.rootId];
  if (root === undefined) return [];
  const options: { value: NodeId; label: string; level: string }[] = [{ value: root.id, label: root.name, level: 'country' }];
  for (const regionId of root.childIds) {
    const region = snapshot.nodes[regionId];
    if (region === undefined) continue;
    options.push({ value: region.id, label: region.name, level: 'region' });
    for (const neighborhoodId of region.childIds) {
      const neighborhood = snapshot.nodes[neighborhoodId];
      if (neighborhood !== undefined) options.push({ value: neighborhood.id, label: `${region.name} › ${neighborhood.name}`, level: 'neighborhood' });
    }
  }
  return options;
}

function LegendSwatch({ style }: { readonly style: SeriesStyle }) {
  return (
    <svg aria-hidden="true" width="22" height="10" className="shrink-0">
      {style.pattern === 'area' && <rect x="0" y="2" width="22" height="8" rx="2" fill={style.color} opacity={0.3} />}
      <line x1="1" y1="5" x2="21" y2="5" stroke={style.color} strokeWidth={2.5} strokeDasharray={style.dash} strokeLinecap="round" />
    </svg>
  );
}

function CapacityChart({ series, visible }: { readonly series: CapacitySeries; readonly visible: ReadonlySet<CapacitySeriesKey> }) {
  const { t, fmt } = useT();
  const data: Datum[] = series.points.map((point: CapacityPoint) => ({ ...point }));
  const formatTick = (iso: string): string => {
    switch (series.bucket) {
      case 'hour':
        return series.range === '24h' ? fmt.hour(iso) : fmt.weekday(iso);
      case 'day':
        return fmt.dayMonth(iso);
      case 'month':
        return fmt.shortMonth(iso);
      case 'year':
        return fmt.year(iso);
    }
  };
  const formatTitle = (iso: string): string => {
    switch (series.bucket) {
      case 'hour':
        return `${fmt.dayMonth(iso)} · ${fmt.hour(iso)}`;
      case 'day':
        return fmt.date(iso);
      case 'month':
        return fmt.monthYear(iso);
      case 'year':
        return fmt.year(iso);
    }
  };
  const simulated = data.filter((d) => d.provenance === 'simulated');
  const firstSimulated = simulated[0];
  const lastSimulated = simulated[simulated.length - 1];
  const showKw = visible.has('greenProducedKw') || visible.has('surplusExportedKw') || visible.has('netGridConsumptionKw');
  const maxLoad = Math.max(110, ...data.map((d) => d.gridLoadPct ?? 0));

  const renderTooltip = (props: TooltipLikeProps) => {
    const d = tooltipDatum(props, isDatum);
    if (d === null) return null;
    return (
      <ChartTooltipCard title={formatTitle(d.timestamp)}>
        <p className="text-ink">
          {d.gridLoadPct === null
            ? t('common.noData')
            : t('capacity.tooltipHeadline', { value: fmt.percent(d.gridLoadPct, 0) })}
        </p>
        {visible.has('greenProducedKw') && (
          <TooltipRow swatch={CHART_COLORS.green} label={t('capacity.series.greenProducedKw')} value={d.greenProducedKw === null ? '—' : t('unit.kwValue', { value: fmt.number(d.greenProducedKw, 1) })} />
        )}
        {visible.has('surplusExportedKw') && (
          <TooltipRow swatch={CHART_COLORS.surplus} label={t('capacity.series.surplusExportedKw')} value={d.surplusExportedKw === null ? '—' : t('unit.kwValue', { value: fmt.number(d.surplusExportedKw, 1) })} />
        )}
        {visible.has('netGridConsumptionKw') && (
          <TooltipRow swatch={CHART_COLORS.net} label={t('capacity.series.netGridConsumptionKw')} value={d.netGridConsumptionKw === null ? '—' : t('unit.kwValue', { value: fmt.number(d.netGridConsumptionKw, 1) })} />
        )}
        <p>{t('capacity.tooltipExporting', { count: d.exportingHouses ?? 0 })}</p>
        <div className="pt-1">
          <ProvenanceBadge provenance={d.provenance} />
        </div>
      </ChartTooltipCard>
    );
  };

  return (
    <figure>
      <div className="h-80 w-full sm:h-96">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 16, right: 4, bottom: 0, left: -6 }}>
            <defs>
              <linearGradient id="capacityGreenFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CHART_COLORS.green} stopOpacity={0.35} />
                <stop offset="100%" stopColor={CHART_COLORS.green} stopOpacity={0.04} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
            {firstSimulated !== undefined && lastSimulated !== undefined && (
              <ReferenceArea
                x1={firstSimulated.timestamp}
                x2={lastSimulated.timestamp}
                yAxisId="pct"
                fill={CHART_COLORS.simulated}
                fillOpacity={0.07}
                stroke={CHART_COLORS.simulated}
                strokeOpacity={0.35}
                strokeDasharray="4 4"
                ifOverflow="extendDomain"
              />
            )}
            <XAxis dataKey="timestamp" tickFormatter={formatTick} tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis
              yAxisId="pct"
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={false}
              width={52}
              domain={[0, Math.ceil(maxLoad / 25) * 25]}
              ticks={Array.from({ length: Math.ceil(maxLoad / 25) + 1 }, (_, index) => index * 25)}
              tickFormatter={(value: number) => fmt.percent(value, 0)}
            />
            <YAxis
              yAxisId="kw"
              orientation="right"
              tickCount={Math.ceil(maxLoad / 25) + 1}
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={false}
              width={showKw ? 52 : 0}
              hide={!showKw}
              tickFormatter={(value: number) => t('unit.kwValue', { value: fmt.number(value, 0) })}
            />
            <Tooltip content={renderTooltip} cursor={{ stroke: CHART_COLORS.axis, strokeDasharray: '3 3' }} />
            <ReferenceLine
              yAxisId="pct"
              y={series.capacityLimitPct}
              stroke={CHART_COLORS.capacity}
              strokeWidth={1.5}
              strokeDasharray="6 4"
              label={{ value: t('capacity.limitLabel'), position: 'insideTopLeft', fill: CHART_COLORS.capacity, fontSize: 12 }}
            />
            {visible.has('greenProducedKw') && (
              <Area yAxisId="kw" type="monotone" dataKey="greenProducedKw" stroke={CHART_COLORS.green} strokeWidth={2} fill="url(#capacityGreenFill)" isAnimationActive={false} connectNulls />
            )}
            {visible.has('netGridConsumptionKw') && (
              <Line yAxisId="kw" type="monotone" dataKey="netGridConsumptionKw" stroke={CHART_COLORS.net} strokeWidth={2} strokeDasharray={SERIES_STYLE.netGridConsumptionKw.dash} dot={false} isAnimationActive={false} />
            )}
            {visible.has('surplusExportedKw') && (
              <Line yAxisId="kw" type="monotone" dataKey="surplusExportedKw" stroke={CHART_COLORS.surplus} strokeWidth={2} strokeDasharray={SERIES_STYLE.surplusExportedKw.dash} dot={false} isAnimationActive={false} />
            )}
            {visible.has('gridLoadPct') && (
              <Line yAxisId="pct" type="monotone" dataKey="gridLoadPct" stroke={CHART_COLORS.load} strokeWidth={2.75} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <ChartDataTable
        caption={t('capacity.chartTitle')}
        headers={[t('capacity.time'), ...CAPACITY_SERIES_KEYS.map((key) => t(`capacity.series.${key}`)), t('capacity.source')]}
        rows={data.map((d) => [
          formatTitle(d.timestamp),
          d.gridLoadPct === null ? '—' : fmt.percent(d.gridLoadPct, 0),
          d.greenProducedKw === null ? '—' : fmt.number(d.greenProducedKw, 1),
          d.surplusExportedKw === null ? '—' : fmt.number(d.surplusExportedKw, 1),
          d.netGridConsumptionKw === null ? '—' : fmt.number(d.netGridConsumptionKw, 1),
          t(`provenance.${effectiveProvenance(d.provenance)}`),
        ])}
      />
    </figure>
  );
}

/** One cell of the summary strip; the lead cell (peak load) is set larger. */
function SummaryCell({ label, icon: Icon, value, unit, hint, lead = false }: { readonly label: string; readonly icon?: LucideIcon; readonly value: string | null; readonly unit?: string; readonly hint?: string; readonly lead?: boolean }) {
  const { t } = useT();
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-ink-muted">
        {Icon !== undefined && <Icon aria-hidden="true" className="size-3.5 text-ink-subtle" />}
        {label}
      </p>
      {value === null ? (
        <p className="mt-1.5 text-sm text-ink-subtle">{t('common.noData')}</p>
      ) : (
        <p className="mt-1 flex items-baseline gap-1">
          <span className={cn('numeric font-semibold tracking-[-0.03em] text-ink', lead ? 'text-[2.25rem] leading-10' : 'text-[1.5rem] leading-8')}>{value}</span>
          {unit !== undefined && <span className="text-xs font-medium text-ink-subtle">{unit}</span>}
        </p>
      )}
      {hint !== undefined && <p className="numeric mt-1 text-xs text-ink-subtle">{hint}</p>}
    </div>
  );
}

export function CapacityPage(_props: PageProps) {
  const { t, fmt } = useT();
  const [scope, setScope] = useState<NodeId>('tn');
  const [range, setRange] = useState<CapacityRange>('24h');
  const [visible, setVisible] = useState<ReadonlySet<CapacitySeriesKey>>(new Set(CAPACITY_SERIES_KEYS));
  const snapshot = useDataQuery('grid-snapshot', (s) => s.getGridSnapshot(), { refreshIntervalMs: 60_000 });
  const series = useDataQuery(`capacity:${scope}:${range}`, (s) => s.getCapacitySeries(scope, range), { refreshIntervalMs: 300_000 });
  const options = useMemo(() => (snapshot.data === undefined ? [] : scopeOptions(snapshot.data)), [snapshot.data]);

  const toggle = (key: CapacitySeriesKey) =>
    setVisible((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        if (next.size > 1) next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });

  const summary = useMemo(() => {
    const points = series.data?.points ?? [];
    const loads = points.filter((p): p is CapacityPoint & { gridLoadPct: number } => p.gridLoadPct !== null);
    const peak = loads.reduce<(typeof loads)[number] | null>((best, p) => (best === null || p.gridLoadPct > best.gridLoadPct ? p : best), null);
    const avg = loads.length === 0 ? null : loads.reduce((sum, p) => sum + p.gridLoadPct, 0) / loads.length;
    const greenPeak = points.reduce((max, p) => Math.max(max, p.greenProducedKw ?? 0), 0);
    const exportingMax = points.reduce((max, p) => Math.max(max, p.exportingHouses ?? 0), 0);
    return { peak, avg, greenPeak, exportingMax, hasSimulated: points.some((p) => p.provenance === 'simulated') };
  }, [series.data]);

  return (
    <div className="space-y-8">
      <PageHeader title={t('capacity.title')} description={t('capacity.description')} />

      {/* Toolbar: scope and range sit on the page, not in their own card. */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <Field label={t('capacity.scope')} className="lg:w-80">
          {({ id }) => (
            <Select
              id={id}
              value={scope}
              onChange={setScope}
              options={options.map((option) => ({
                value: option.value,
                label: option.level === 'country' ? t('grid.countryName') : option.label,
              }))}
            />
          )}
        </Field>
        <div>
          <p className="mb-1.5 text-sm font-medium text-ink">{t('capacity.range')}</p>
          <Segmented ariaLabel={t('capacity.range')} value={range} onChange={setRange} options={CAPACITY_RANGES.map((value) => ({ value, label: t(`capacity.rangeLabel.${value}`) }))} />
        </div>
      </div>

      <section aria-label={t('capacity.chartTitle')} className="metric-strip grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
        <SummaryCell
          lead
          label={t('capacity.peakLoad')}
          icon={Gauge}
          value={summary.peak === null ? null : fmt.percent(summary.peak.gridLoadPct, 0)}
          hint={summary.peak === null ? undefined : t('capacity.atTime', { time: fmt.dateTime(summary.peak.timestamp) })}
        />
        <SummaryCell label={t('capacity.avgLoad')} value={summary.avg === null ? null : fmt.percent(summary.avg, 0)} />
        <SummaryCell label={t('capacity.greenPeak')} icon={Leaf} value={fmt.number(summary.greenPeak, 1)} unit={t('unit.kw')} />
        <SummaryCell label={t('capacity.exportingMax')} icon={Sun} value={fmt.number(summary.exportingMax, 0)} />
      </section>

      <Card
        title={t('capacity.chartTitle')}
        description={t(`capacity.aggregation.${series.data?.bucket ?? 'hour'}`)}
        actions={
          <div className="flex flex-wrap gap-1.5">
            {/* Grid aggregates are generated by the demo adapter; a live backend would report measured here. */}
            <ProvenanceBadge provenance="simulated" />
          </div>
        }
      >
        <div role="group" aria-label={t('capacity.seriesToggle')} className="mb-4 flex flex-wrap gap-2">
          {CAPACITY_SERIES_KEYS.map((key) => {
            const on = visible.has(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(key)}
                className={cn(
                  'flex min-h-9 items-center gap-2 rounded-full border px-3 text-[0.8125rem] font-medium transition-colors focus-ring max-md:min-h-11',
                  on ? 'border-line bg-surface text-ink hover:border-line-strong' : 'border-dashed border-line bg-transparent text-ink-subtle line-through',
                )}
              >
                <LegendSwatch style={SERIES_STYLE[key]} />
                {t(`capacity.series.${key}`)}
              </button>
            );
          })}
          <span className="flex items-center gap-2 px-1 text-sm text-ink-muted">
            <svg aria-hidden="true" width="22" height="10">
              <line x1="1" y1="5" x2="21" y2="5" stroke={CHART_COLORS.capacity} strokeWidth={2} strokeDasharray="6 4" />
            </svg>
            {t('capacity.limitLegend')}
          </span>
        </div>
        <QueryBoundary query={series} loadingLines={8}>
          {(data) => <CapacityChart series={data} visible={visible} />}
        </QueryBoundary>
        {summary.hasSimulated && (
          <InlineAlert tone="simulated" icon={FlaskConical} className="mt-4">
            {series.data?.measuredFrom === null || series.data?.measuredFrom === undefined
              ? t('capacity.simulatedAll')
              : t('capacity.simulatedNote', { date: fmt.date(series.data.measuredFrom) })}
          </InlineAlert>
        )}
      </Card>
    </div>
  );
}
