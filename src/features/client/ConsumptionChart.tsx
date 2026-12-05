import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ConsumptionPoint, ConsumptionSeries } from '@/types';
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

interface Datum {
  readonly start: string;
  readonly kwh: number | null;
  readonly isPeak: boolean;
}

function isDatum(value: unknown): value is Datum {
  return typeof value === 'object' && value !== null && 'start' in value && 'kwh' in value;
}

export function ConsumptionChart({ series, height = 280 }: { readonly series: ConsumptionSeries; readonly height?: number }) {
  const { t, fmt } = useT();
  const data: Datum[] = series.points.map((point: ConsumptionPoint) => ({ start: point.start, kwh: point.kwh, isPeak: point.isPeak }));
  const formatTick = (iso: string): string => (series.bucket === 'hour' ? fmt.hour(iso) : series.view === 'weekly' ? fmt.weekday(iso) : fmt.dayMonth(iso));

  const renderTooltip = (props: TooltipLikeProps) => {
    const datum = tooltipDatum(props, isDatum);
    if (datum === null) return null;
    const title = series.bucket === 'hour' ? `${fmt.dayMonth(datum.start)} · ${fmt.hour(datum.start)}` : fmt.date(datum.start);
    return (
      <ChartTooltipCard title={title}>
        <TooltipRow
          swatch={datum.isPeak ? CHART_COLORS.peak : CHART_COLORS.load}
          label={t('consumption.energy')}
          value={datum.kwh === null ? t('common.notYetMeasured') : t('unit.kwhValue', { value: fmt.number(datum.kwh, 2) })}
        />
        {datum.isPeak && <p className="font-medium text-warning-ink">{t('consumption.peakMarker')}</p>}
      </ChartTooltipCard>
    );
  };

  return (
    <figure>
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
            <XAxis
              dataKey="start"
              tickFormatter={formatTick}
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              minTickGap={18}
            />
            <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={48} tickFormatter={(value: number) => fmt.number(value, 1)} />
            <Tooltip cursor={{ fill: CHART_COLORS.cursor }} content={renderTooltip} />
            <Bar dataKey="kwh" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
              {data.map((datum) => (
                <Cell key={datum.start} fill={datum.isPeak ? CHART_COLORS.peak : CHART_COLORS.load} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ChartDataTable
        caption={t('consumption.tableCaption')}
        headers={[t('consumption.period'), t('consumption.energy')]}
        rows={data.map((datum) => [
          series.bucket === 'hour' ? fmt.hour(datum.start) : fmt.date(datum.start),
          datum.kwh === null ? t('common.notYetMeasured') : t('unit.kwhValue', { value: fmt.number(datum.kwh, 2) }),
        ])}
      />
    </figure>
  );
}
