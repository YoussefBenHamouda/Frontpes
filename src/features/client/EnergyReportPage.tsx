import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Award, CalendarRange, Clock, Lightbulb, Users } from 'lucide-react';
import type { MonthlyTrendPoint } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { yearMonthToIso } from '@/lib/format';
import { ProvenanceBadge } from '@/components/ui/Badges';
import { Card, KpiTile, PageHeader } from '@/components/ui/Card';
import { EmptyState, InlineAlert, QueryBoundary } from '@/components/ui/Feedback';
import {
  AXIS_TICK,
  CHART_COLORS,
  ChartDataTable,
  ChartTooltipCard,
  TooltipRow,
  tooltipDatum,
  type TooltipLikeProps,
} from '@/components/charts/chartKit';

interface TrendDatum {
  readonly month: string;
  readonly kwh: number | null;
}

function isTrendDatum(value: unknown): value is TrendDatum {
  return typeof value === 'object' && value !== null && 'month' in value && 'kwh' in value;
}

function scoreTone(score: number): 'normal' | 'ai_anomaly' | 'confirmed_fault' {
  if (score >= 65) return 'normal';
  if (score >= 45) return 'ai_anomaly';
  return 'confirmed_fault';
}

export function EnergyReportPage({ user }: PageProps) {
  const { t, fmt } = useT();
  const houseId = user.houseId ?? '';
  const report = useDataQuery(`report:${houseId}`, (s) => s.getMonthlyEnergyReport(houseId), { enabled: user.houseId !== null });

  if (user.houseId === null) return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;

  return (
    <QueryBoundary query={report} loadingLines={8}>
      {(data) => {
        const monthLabel = fmt.monthYear(yearMonthToIso(data.month));
        const trend: TrendDatum[] = data.trend.map((point: MonthlyTrendPoint) => ({ month: point.month, kwh: point.kwh }));
        const renderTooltip = (props: TooltipLikeProps) => {
          const datum = tooltipDatum(props, isTrendDatum);
          if (datum === null) return null;
          return (
            <ChartTooltipCard title={fmt.monthYear(yearMonthToIso(datum.month))}>
              <TooltipRow
                swatch={CHART_COLORS.load}
                label={t('consumption.energy')}
                value={datum.kwh === null ? t('common.noData') : t('unit.kwhValue', { value: fmt.number(datum.kwh, 0) })}
              />
            </ChartTooltipCard>
          );
        };
        return (
          <div className="space-y-5">
            <PageHeader
              title={t('report.title', { month: monthLabel })}
              description={t('report.description')}
              actions={<ProvenanceBadge provenance={data.provenance} />}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiTile
                label={t('report.total')}
                icon={CalendarRange}
                value={data.totalKwh === null ? null : fmt.number(data.totalKwh, 0)}
                unit={t('unit.kwh')}
                emptyLabel={t('common.noData')}
                hint={
                  data.changePct === null
                    ? t('common.noComparison')
                    : t(data.changePct > 0 ? 'report.moreThanPrevious' : 'report.lessThanPrevious', {
                        value: fmt.percent(Math.abs(data.changePct)),
                      })
                }
              />
              <KpiTile
                label={t('report.dailyAverage')}
                value={data.dailyAverageKwh === null ? null : fmt.number(data.dailyAverageKwh, 1)}
                unit={t('unit.kwh')}
                emptyLabel={t('common.noData')}
                hint={data.peakDay === null ? undefined : t('report.peakDay', { date: fmt.date(data.peakDay.date), value: fmt.number(data.peakDay.kwh, 1) })}
              />
              <KpiTile
                label={t('report.eveningShare')}
                icon={Clock}
                value={data.peakWindowSharePct === null ? null : fmt.percent(data.peakWindowSharePct, 0)}
                emptyLabel={t('common.noData')}
                hint={t('report.eveningShareHint')}
              />
              <KpiTile
                label={t('report.score')}
                icon={Award}
                value={data.efficiencyScore === null ? null : t('report.scoreValue', { value: data.efficiencyScore })}
                emptyLabel={t('report.scoreUnavailable')}
                badge={<ProvenanceBadge provenance="estimated" />}
                hint={
                  data.efficiencyScore === null ? undefined : (
                    <span data-tone={scoreTone(data.efficiencyScore)} className="tone-text font-medium">
                      {t(`report.scoreBand.${scoreTone(data.efficiencyScore)}`)}
                    </span>
                  )
                }
              />
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              <Card className="lg:col-span-2" title={t('report.trendTitle')} description={t('report.trendDescription')}>
                <figure>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={trend} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
                        <defs>
                          <linearGradient id="reportTrendFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={CHART_COLORS.load} stopOpacity={0.28} />
                            <stop offset="100%" stopColor={CHART_COLORS.load} stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
                        <XAxis
                          dataKey="month"
                          tickFormatter={(value: string) => fmt.shortMonth(yearMonthToIso(value))}
                          tick={AXIS_TICK}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={48} tickFormatter={(value: number) => fmt.number(value, 0)} />
                        <Tooltip content={renderTooltip} cursor={{ stroke: CHART_COLORS.axis, strokeDasharray: '3 3' }} />
                        <Area
                          type="monotone"
                          dataKey="kwh"
                          stroke={CHART_COLORS.load}
                          strokeWidth={2.5}
                          fill="url(#reportTrendFill)"
                          dot={{ r: 3, fill: CHART_COLORS.load, strokeWidth: 0 }}
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                  <ChartDataTable
                    caption={t('report.trendTitle')}
                    headers={[t('report.month'), t('consumption.energy')]}
                    rows={trend.map((d) => [
                      fmt.monthYear(yearMonthToIso(d.month)),
                      d.kwh === null ? t('common.noData') : t('unit.kwhValue', { value: fmt.number(d.kwh, 0) }),
                    ])}
                  />
                </figure>
              </Card>

              <Card title={t('report.comparisonTitle')} icon={Users} actions={<ProvenanceBadge provenance="estimated" />}>
                {data.neighborhoodMedianKwh === null || data.totalKwh === null ? (
                  <p className="text-sm text-ink-muted">{t('report.comparisonUnavailable')}</p>
                ) : (
                  <div className="space-y-4">
                    {[
                      { label: t('report.yourHome'), value: data.totalKwh, className: 'bg-primary' },
                      { label: t('report.neighbourhoodMedian'), value: data.neighborhoodMedianKwh, className: 'bg-chart-net' },
                    ].map((row) => {
                      const max = Math.max(data.totalKwh ?? 0, data.neighborhoodMedianKwh ?? 0, 1);
                      return (
                        <div key={row.label}>
                          <div className="mb-1 flex justify-between text-sm">
                            <span className="text-ink">{row.label}</span>
                            <span className="font-semibold tabular-nums text-ink">{t('unit.kwhValue', { value: fmt.number(row.value, 0) })}</span>
                          </div>
                          <div className="h-2.5 rounded-full bg-surface-sunken">
                            <div className={cn('h-full rounded-full', row.className)} style={{ width: `${((row.value / max) * 100).toString()}%` }} />
                          </div>
                        </div>
                      );
                    })}
                    <p className="text-xs text-ink-muted">{t('report.comparisonNote')}</p>
                  </div>
                )}
              </Card>
            </div>

            <Card title={t('report.tipsTitle')} icon={Lightbulb} description={t('report.tipsDescription')}>
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {data.tipIds.map((tip) => (
                  <li key={tip} className="rounded-xl border border-line bg-surface-muted p-4">
                    <p className="font-semibold text-ink">{t(`ecoTip.${tip}.title`)}</p>
                    <p className="mt-1 text-sm text-ink-muted">{t(`ecoTip.${tip}.body`)}</p>
                  </li>
                ))}
              </ul>
            </Card>

            <InlineAlert tone="estimated">{t('report.honestyNote')}</InlineAlert>
          </div>
        );
      }}
    </QueryBoundary>
  );
}
