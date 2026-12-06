import { useMemo, useState, type ReactNode } from 'react';
import { CalendarDays, ChartArea, Info, RotateCcw, ScanSearch, TrendingUp } from 'lucide-react';
import type { ConsumptionSeries, ConsumptionView } from '@/types';
import { CONSUMPTION_VIEWS } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { ProvenanceBadge, ToneBadge } from '@/components/ui/Badges';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Card';
import { EmptyState, InlineAlert, LoadingBlock, QueryBoundary } from '@/components/ui/Feedback';
import { Segmented, Switch } from '@/components/ui/Form';
import { TimelineChart, buildTimeline, type TimelineRange } from './consumption/TimelineChart';
import { DayCalendar, HeatLegend, HourStrip } from './consumption/CalendarHeatmap';
import { isIncomplete, percentChange, sumKwh } from './consumption/analysis';

type Mode = 'timeline' | 'calendar';

function isView(value: string | null): value is ConsumptionView {
  return value !== null && (CONSUMPTION_VIEWS as readonly string[]).includes(value);
}

/** Previous 7 days, taken from the 30-day series (same meter, same buckets). */
function previousWeek(weekly: ConsumptionSeries, monthly: ConsumptionSeries | undefined): (number | null)[] | null {
  const first = weekly.points[0];
  if (monthly === undefined || first === undefined) return null;
  const index = monthly.points.findIndex((point) => point.start === first.start);
  if (index < 7) return null;
  return monthly.points.slice(index - 7, index).map((point) => point.kwh);
}

function SummaryCell({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="min-w-0 bg-surface px-5 py-4">
      <p className="text-[0.8125rem] font-medium text-ink-muted">{label}</p>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

function Figure({ value, unit }: { readonly value: string | null; readonly unit?: string }) {
  const { t } = useT();
  if (value === null) return <span className="text-sm text-ink-subtle">{t('common.noData')}</span>;
  return (
    <span className="flex items-baseline gap-1">
      <span className="numeric text-[1.375rem] font-semibold leading-7 tracking-[-0.02em] text-ink">{value}</span>
      {unit !== undefined && <span className="text-xs font-medium text-ink-subtle">{unit}</span>}
    </span>
  );
}

export function ConsumptionPage({ user, viewParam }: PageProps & { readonly viewParam: string | null }) {
  const { t, fmt } = useT();
  const [mode, setMode] = useState<Mode>('timeline');
  const [view, setViewState] = useState<ConsumptionView>(isView(viewParam) ? viewParam : 'daily');
  const [compare, setCompare] = useState(true);
  const [range, setRange] = useState<TimelineRange | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const houseId = user.houseId ?? '';
  const enabled = user.houseId !== null;
  const series = useDataQuery(`consumption:${houseId}:${view}`, (s) => s.getConsumptionSeries(houseId, view), { enabled, refreshIntervalMs: 300_000 });
  const monthly = useDataQuery(`consumption:${houseId}:monthly`, (s) => s.getConsumptionSeries(houseId, 'monthly'), { enabled, refreshIntervalMs: 300_000 });
  const daily = useDataQuery(`consumption:${houseId}:daily`, (s) => s.getConsumptionSeries(houseId, 'daily'), { enabled, refreshIntervalMs: 300_000 });
  const kpis = useDataQuery(`kpis:${houseId}`, (s) => s.getClientKpis(houseId), { enabled, refreshIntervalMs: 60_000 });

  const setView = (next: ConsumptionView) => {
    setViewState(next);
    setRange(null);
  };

  const previous = useMemo(
    () => (series.data !== undefined && series.data.view === 'weekly' ? previousWeek(series.data, monthly.data) : null),
    [series.data, monthly.data],
  );

  if (!enabled) return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;

  const comparisonAvailable = view === 'weekly' && previous !== null;
  const changeVsPrevious =
    view === 'daily'
      ? (kpis.data?.todayVsYesterdayPct ?? null)
      : view === 'weekly'
        ? (kpis.data?.weekVsPreviousPct ?? percentChange(series.data === undefined ? null : sumKwh(series.data.points), previous === null ? null : previous.reduce<number>((sum, value) => sum + (value ?? 0), 0)))
        : null;

  return (
    <div>
      <PageHeader
        title={t('consumption.title')}
        description={t('consumption.description')}
        actions={
          <Segmented
            ariaLabel={t('consumption.modeLabel')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'timeline', label: t('consumption.mode.timeline') },
              { value: 'calendar', label: t('consumption.mode.calendar') },
            ]}
          />
        }
      />

      {mode === 'timeline' ? (
        <QueryBoundary query={series} loadingLines={8}>
          {(data) => {
            const timeline = buildTimeline(data, comparisonAvailable && compare ? previous : null);
            const unusual = timeline.filter((datum) => datum.variation !== null);
            const peakText =
              data.peak === null
                ? null
                : data.peak.bucket === 'hour'
                  ? t('consumption.peakHourAt', { time: fmt.hour(data.peak.start) })
                  : t('consumption.peakDayOn', { date: fmt.date(data.peak.start) });
            return (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
                  <SummaryCell label={t(`consumption.total.${view}`)}>
                    <Figure value={data.totalKwh === null ? null : fmt.number(data.totalKwh, 1)} unit={t('unit.kwh')} />
                  </SummaryCell>
                  <SummaryCell label={t(data.bucket === 'hour' ? 'consumption.averagePerHour' : 'consumption.averagePerDay')}>
                    <Figure value={data.averageKwh === null ? null : fmt.number(data.averageKwh, 2)} unit={t('unit.kwh')} />
                  </SummaryCell>
                  <SummaryCell label={t('consumption.peak')}>
                    <Figure value={data.peak === null ? null : fmt.number(data.peak.kwh, 2)} unit={t('unit.kwh')} />
                    {peakText !== null && data.peak !== null && (
                      <p className="mt-0.5 text-xs text-ink-subtle">
                        {peakText} · {t('consumption.peakShare', { value: fmt.percent(data.peak.shareOfTotalPct) })}
                      </p>
                    )}
                  </SummaryCell>
                  <SummaryCell label={t('consumption.vsPrevious')}>
                    {changeVsPrevious === null ? (
                      <span className="text-sm text-ink-subtle">{t('common.noComparison')}</span>
                    ) : (
                      <span className={cn('numeric text-[1.375rem] font-semibold leading-7 tracking-[-0.02em]', changeVsPrevious > 0 ? 'text-warning-ink' : 'text-success-ink')}>
                        {fmt.signedPercent(changeVsPrevious)}
                      </span>
                    )}
                    <p className="mt-0.5 text-xs text-ink-subtle">{t(`consumption.vsPreviousHint.${view}`)}</p>
                  </SummaryCell>
                </div>

                <section className="card overflow-hidden" aria-labelledby="timeline-title">
                  <div className="hairline flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ChartArea aria-hidden="true" className="size-4 text-ink-subtle" strokeWidth={1.75} />
                      <h2 id="timeline-title" className="text-[0.9375rem] font-semibold text-ink">
                        {t(`consumption.chartTitle.${view}`)}
                      </h2>
                      <ProvenanceBadge provenance="measured" />
                    </div>
                    <Segmented
                      ariaLabel={t('consumption.viewLabel')}
                      value={view}
                      onChange={setView}
                      options={CONSUMPTION_VIEWS.map((value) => ({ value, label: t(`consumption.view.${value}`) }))}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
                      <span className="font-medium text-ink-subtle">{t('consumption.unitLabel')}</span>
                      <span className="flex items-center gap-1.5">
                        <span aria-hidden="true" className="inline-block h-0.5 w-4 rounded-full bg-chart-load" />
                        {t('consumption.legendEnergy')}
                      </span>
                      {comparisonAvailable && compare && (
                        <span className="flex items-center gap-1.5">
                          <span aria-hidden="true" className="inline-block w-4 border-t-2 border-dashed border-chart-previous" />
                          {t('timeline.previousPeriod')}
                        </span>
                      )}
                      <span className="flex items-center gap-1.5">
                        <span aria-hidden="true" className="inline-block size-2.5 rounded-full bg-state-anomaly" />
                        {t('consumption.legendPeak')}
                      </span>
                      {unusual.length > 0 && (
                        <span className="flex items-center gap-1.5">
                          <span aria-hidden="true" className="inline-block size-2.5 rounded-full border-[1.5px] border-dashed border-chart-load" />
                          {t('consumption.legendUnusual')}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {range !== null && (
                        <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => setRange(null)}>
                          {t('consumption.resetZoom')}
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="px-3 pb-2 pt-3 sm:px-4">
                    <TimelineChart series={data} previous={comparisonAvailable && compare ? previous : null} height={320} range={range} onRangeChange={setRange} />
                  </div>
                  <div className="hairline grid gap-4 border-t px-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <div>
                      <Switch
                        checked={comparisonAvailable && compare}
                        onChange={setCompare}
                        label={t('consumption.compareLabel')}
                        description={comparisonAvailable ? t('consumption.compareHint') : t(`consumption.compareUnavailable.${view}`)}
                      />
                    </div>
                    <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-muted">
                      <ScanSearch aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-subtle" />
                      {data.points.length > 8 ? t('consumption.zoomHint') : t('consumption.zoomHintShort')}
                    </p>
                  </div>
                </section>

                {unusual.length > 0 && (
                  <section aria-labelledby="unusual-title" className="rounded-xl border border-line bg-surface p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 id="unusual-title" className="flex items-center gap-2 text-sm font-semibold text-ink">
                        <TrendingUp aria-hidden="true" className="size-4 text-ink-subtle" />
                        {t('consumption.unusualTitle')}
                      </h2>
                      <ToneBadge tone="estimated">{t('consumption.unusualMethod')}</ToneBadge>
                    </div>
                    <ul className="mt-3 flex flex-wrap gap-2">
                      {unusual.map((datum) => (
                        <li key={datum.start}>
                          <button
                            type="button"
                            onClick={() =>
                              setRange(
                                data.points.length > 8
                                  ? { startIndex: Math.max(0, datum.index - 3), endIndex: Math.min(data.points.length - 1, datum.index + 3) }
                                  : null,
                              )
                            }
                            className="flex min-h-9 items-center gap-2 rounded-lg border border-line px-3 text-[0.8125rem] text-ink transition-colors hover:bg-surface-hover focus-ring"
                          >
                            <span className="numeric font-medium">{data.bucket === 'hour' ? fmt.hour(datum.start) : fmt.dayMonth(datum.start)}</span>
                            <span className="numeric text-ink-muted">{datum.kwh === null ? '' : t('unit.kwhValue', { value: fmt.number(datum.kwh, 2) })}</span>
                            <span className="text-ink-subtle">· {t(`consumption.variationShort.${datum.variation ?? 'high'}`)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {data.points.some((point) => point.kwh === null) && <p className="text-xs text-ink-subtle">{t('consumption.futureNote')}</p>}
                <InlineAlert tone="estimated" icon={Info}>
                  {t('consumption.honestyNote')}
                </InlineAlert>
              </div>
            );
          }}
        </QueryBoundary>
      ) : (
        <div className="space-y-6">
          <section className="card overflow-hidden" aria-labelledby="calendar-title">
            <div className="hairline flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <CalendarDays aria-hidden="true" className="size-4 text-ink-subtle" strokeWidth={1.75} />
                <h2 id="calendar-title" className="text-[0.9375rem] font-semibold text-ink">
                  {t('heatmap.calendarTitle')}
                </h2>
                <ProvenanceBadge provenance="measured" />
              </div>
              <HeatLegend />
            </div>
            <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
              {monthly.data === undefined ? (
                <LoadingBlock lines={6} />
              ) : (
                <DayCalendar series={monthly.data} selected={selectedDay} onSelect={setSelectedDay} />
              )}
              <aside className="rounded-xl bg-surface-muted p-4" aria-live="polite">
                {(() => {
                  const point = monthly.data?.points.find((candidate) => candidate.start === selectedDay);
                  if (point === undefined || monthly.data === undefined) {
                    return <p className="text-sm text-ink-muted">{t('heatmap.selectHint')}</p>;
                  }
                  const average = monthly.data.averageKwh;
                  const partial = point.kwh !== null && isIncomplete(point, monthly.data.bucket, Date.now());
                  const diff = partial || point.kwh === null || average === null || average === 0 ? null : ((point.kwh - average) / average) * 100;
                  const scale = Math.max(point.kwh ?? 0, average ?? 0, ...monthly.data.points.map((candidate) => candidate.kwh ?? 0));
                  const compareRows: readonly (readonly [string, number | null, boolean])[] = [
                    [partial ? `${t('heatmap.thisDay')} (${t('heatmap.soFar')})` : t('heatmap.thisDay'), point.kwh, true],
                    [t('heatmap.average30'), average, false],
                  ];
                  return (
                    <div>
                      <p className="text-eyebrow uppercase text-ink-subtle">{fmt.date(point.start)}</p>
                      <p className="mt-2 flex items-baseline gap-1">
                        <span className="numeric text-[1.75rem] font-semibold tracking-[-0.02em] text-ink">{point.kwh === null ? '—' : fmt.number(point.kwh, 1, 1)}</span>
                        <span className="text-sm text-ink-subtle">{t('unit.kwh')}</span>
                      </p>
                      {diff !== null && (
                        <p className={cn('numeric mt-1 text-sm font-medium', diff > 0 ? 'text-warning-ink' : 'text-success-ink')}>
                          {t('heatmap.vsAverage', { value: fmt.signedPercent(diff) })}
                        </p>
                      )}
                      {point.isPeak && <p className="mt-2 text-sm font-medium text-warning-ink">{t('consumption.peakMarker')}</p>}
                      <dl className="mt-4 space-y-2.5 border-t border-line-subtle pt-3.5">
                        {compareRows.map(([label, value, own]) => (
                          <div key={label}>
                            <dt className="flex items-baseline justify-between gap-2 text-xs text-ink-muted">
                              {label}
                              <span className="numeric font-medium text-ink">{value === null ? '—' : t('unit.kwhValue', { value: fmt.number(value, 1, 1) })}</span>
                            </dt>
                            <dd aria-hidden="true" className="heat-bar mt-1 text-chart-load" data-dim={own ? undefined : 'true'}>
                              <span style={{ width: `${(value === null || scale <= 0 ? 0 : (value / scale) * 100).toFixed(1)}%` }} />
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <div className="mt-3">
                        <ProvenanceBadge provenance={point.provenance} />
                      </div>
                    </div>
                  );
                })()}
              </aside>
            </div>
          </section>

          <section className="card p-5" aria-labelledby="hours-title">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 id="hours-title" className="text-[0.9375rem] font-semibold text-ink">
                {t('heatmap.hoursTitle')}
              </h2>
              <ProvenanceBadge provenance="measured" />
            </div>
            {daily.data === undefined ? <LoadingBlock lines={2} /> : <HourStrip series={daily.data} />}
            <p className="mt-4 text-xs text-ink-subtle">{t('heatmap.hourHistoryNote')}</p>
          </section>
        </div>
      )}
    </div>
  );
}
