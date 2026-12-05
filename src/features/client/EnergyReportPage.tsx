/**
 * Editorial monthly energy report. Every figure comes from the monthly report
 * returned by the data service (whole-house meter totals). There is no
 * arbitrary score and no export: the report is read on screen.
 */
import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  ArrowRight,
  CalendarDays,
  ListChecks,
  Minus,
  MoonStar,
  Plug,
  Sun,
  Target,
  Thermometer,
  Timer,
  TrendingDown,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { EcoTipId, MonthlyEnergyReport } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { yearMonthToIso } from '@/lib/format';
import { ProvenanceBadge } from '@/components/ui/Badges';
import { Button } from '@/components/ui/Button';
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

const SECTIONS = ['overview', 'evolution', 'patterns', 'tips', 'next'] as const;
type SectionId = (typeof SECTIONS)[number];

/** A first, realistic step: 5 % below this month. Shown as a suggestion only. */
const OBJECTIVE_REDUCTION = 0.05;

const TIP_ICON: Readonly<Record<EcoTipId, LucideIcon>> = {
  shift_to_off_peak: MoonStar,
  reduce_standby: Plug,
  water_heater_timer: Timer,
  cooling_setpoint: Thermometer,
  watch_peak_days: CalendarDays,
  explore_solar: Sun,
};

interface TrendDatum {
  readonly month: string;
  readonly kwh: number | null;
  readonly current: boolean;
}

function isTrendDatum(value: unknown): value is TrendDatum {
  return typeof value === 'object' && value !== null && 'month' in value && 'kwh' in value && 'current' in value;
}

function anchorId(section: SectionId): string {
  return `report-${section}`;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Highlights the section currently in view. */
function useActiveSection(): SectionId {
  const [active, setActive] = useState<SectionId>('overview');
  useEffect(() => {
    const elements = SECTIONS.map((section) => document.getElementById(anchorId(section))).filter((element): element is HTMLElement => element !== null);
    if (elements.length === 0 || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const first = visible[0];
        if (first === undefined) return;
        const match = SECTIONS.find((section) => anchorId(section) === first.target.id);
        if (match !== undefined) setActive(match);
      },
      { rootMargin: '-20% 0px -60% 0px' },
    );
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);
  return active;
}

function ReportSection({ id, index, title, lead, children, aside }: { readonly id: SectionId; readonly index: number; readonly title: string; readonly lead?: string; readonly children: ReactNode; readonly aside?: ReactNode }) {
  return (
    <section id={anchorId(id)} aria-labelledby={`${anchorId(id)}-title`} className="report-section scroll-mt-28">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="numeric text-eyebrow uppercase text-ink-subtle">{String(index).padStart(2, '0')}</p>
          <h2 id={`${anchorId(id)}-title`} className="mt-1 text-xl font-semibold tracking-[-0.02em] text-ink sm:text-[1.375rem]">
            {title}
          </h2>
          {lead !== undefined && <p className="mt-1.5 max-w-2xl text-[0.9375rem] leading-relaxed text-ink-muted">{lead}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}

function Figure({ label, value, unit, note, emphasis = false }: { readonly label: string; readonly value: string | null; readonly unit?: string; readonly note?: ReactNode; readonly emphasis?: boolean }) {
  const { t } = useT();
  return (
    <div className="min-w-0">
      <p className="text-[0.8125rem] font-medium text-ink-muted">{label}</p>
      {value === null ? (
        <p className="mt-2 text-sm text-ink-subtle">{t('common.noData')}</p>
      ) : (
        <p className="mt-1.5 flex items-baseline gap-1.5">
          <span className={cn('numeric font-semibold tracking-[-0.03em] text-ink', emphasis ? 'text-[2.75rem] leading-none sm:text-[3.25rem]' : 'text-[1.75rem] leading-none')}>{value}</span>
          {unit !== undefined && <span className="text-sm text-ink-muted">{unit}</span>}
        </p>
      )}
      {note !== undefined && <div className="mt-2 text-[0.8125rem] text-ink-muted">{note}</div>}
    </div>
  );
}

function ChangeNote({ changePct }: { readonly changePct: number | null }) {
  const { t, fmt } = useT();
  if (changePct === null) return <span>{t('common.noComparison')}</span>;
  const Icon = changePct < 0 ? TrendingDown : changePct > 0 ? TrendingUp : Minus;
  const tone = changePct < 0 ? 'normal' : changePct > 0 ? 'ai_anomaly' : 'neutral';
  return (
    <span className="inline-flex items-center gap-1.5">
      <span data-tone={tone} className="tone-badge numeric">
        <Icon aria-hidden="true" className="size-3.5" strokeWidth={2.25} />
        {fmt.signedPercent(changePct, 1)}
      </span>
      {t('report.vsPreviousMonth')}
    </span>
  );
}

function TrendChart({ report }: { readonly report: MonthlyEnergyReport }) {
  const { t, fmt } = useT();
  const data: TrendDatum[] = report.trend.map((point) => ({ month: point.month, kwh: point.kwh, current: point.month === report.month }));
  const kwhText = (value: number | null) => (value === null ? t('common.noData') : t('unit.kwhValue', { value: fmt.number(value, 0) }));

  const renderTooltip = (props: TooltipLikeProps) => {
    const datum = tooltipDatum(props, isTrendDatum);
    if (datum === null) return null;
    return (
      <ChartTooltipCard title={fmt.monthYear(yearMonthToIso(datum.month))}>
        <TooltipRow swatch={CHART_COLORS.load} label={t('consumption.energy')} value={kwhText(datum.kwh)} />
        {datum.current && <p className="text-xs font-medium text-primary">{t('report.thisMonth')}</p>}
      </ChartTooltipCard>
    );
  };

  const renderDot = (props: unknown): ReactElement<SVGElement> => {
    const candidate = props as { cx?: number; cy?: number; payload?: unknown; index?: number };
    const key = `trend-dot-${String(candidate.index ?? 0)}`;
    if (typeof candidate.cx !== 'number' || typeof candidate.cy !== 'number' || !isTrendDatum(candidate.payload)) return <g key={key} />;
    if (candidate.payload.current) {
      return (
        <g key={key}>
          <circle cx={candidate.cx} cy={candidate.cy} r={9} fill={CHART_COLORS.load} fillOpacity={0.16} />
          <circle cx={candidate.cx} cy={candidate.cy} r={4.5} fill={CHART_COLORS.load} stroke="var(--surface)" strokeWidth={2} />
        </g>
      );
    }
    return <circle key={key} cx={candidate.cx} cy={candidate.cy} r={3} fill="var(--surface)" stroke={CHART_COLORS.load} strokeWidth={1.75} />;
  };

  return (
    <figure>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: -8 }}>
            <defs>
              <linearGradient id="reportTrendFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CHART_COLORS.load} stopOpacity={0.26} />
                <stop offset="100%" stopColor={CHART_COLORS.load} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
            <XAxis dataKey="month" tickFormatter={(value: string) => fmt.shortMonth(yearMonthToIso(value))} tick={AXIS_TICK} tickLine={false} axisLine={false} />
            <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={48} tickFormatter={(value: number) => fmt.number(value, 0)} />
            <Tooltip content={renderTooltip} cursor={{ stroke: CHART_COLORS.axis, strokeDasharray: '3 3' }} isAnimationActive={false} />
            <Area type="monotone" dataKey="kwh" stroke={CHART_COLORS.load} strokeWidth={2.5} fill="url(#reportTrendFill)" dot={renderDot} activeDot={false} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <ChartDataTable
        caption={t('report.trendTitle')}
        headers={[t('report.month'), t('consumption.energy')]}
        rows={data.map((datum) => [fmt.monthYear(yearMonthToIso(datum.month)), kwhText(datum.kwh)])}
      />
    </figure>
  );
}

function TipIllustration({ tip }: { readonly tip: EcoTipId }) {
  const Icon = TIP_ICON[tip];
  return (
    <span className="tip-art" data-tip={tip} aria-hidden="true">
      <span className="tip-art-ring" />
      <span className="tip-art-ring tip-art-ring-2" />
      <Icon className="relative size-6" strokeWidth={1.6} />
    </span>
  );
}

function ReportBody({ report, navigate }: { readonly report: MonthlyEnergyReport; readonly navigate: PageProps['navigate'] }) {
  const { t, fmt } = useT();
  const active = useActiveSection();
  const monthLabel = fmt.monthYear(yearMonthToIso(report.month));

  const extremes = useMemo(() => {
    const measured = report.trend.filter((point): point is typeof point & { kwh: number } => point.kwh !== null);
    if (measured.length === 0) return null;
    const sorted = [...measured].sort((a, b) => a.kwh - b.kwh);
    const low = sorted[0];
    const high = sorted[sorted.length - 1];
    if (low === undefined || high === undefined) return null;
    const average = measured.reduce((sum, point) => sum + point.kwh, 0) / measured.length;
    return { low, high, average };
  }, [report.trend]);

  const lead =
    report.totalKwh === null
      ? t('report.leadNoData', { month: monthLabel })
      : report.changePct === null || Math.abs(report.changePct) < 0.5
        ? t('report.leadFlat', { total: fmt.number(report.totalKwh, 0), month: monthLabel })
        : t(report.changePct < 0 ? 'report.leadDown' : 'report.leadUp', {
            total: fmt.number(report.totalKwh, 0),
            month: monthLabel,
            change: fmt.percent(Math.abs(report.changePct), 1),
          });

  const peakRatio = report.peakDay !== null && report.dailyAverageKwh !== null && report.dailyAverageKwh > 0 ? report.peakDay.kwh / report.dailyAverageKwh : null;
  const evening = report.peakWindowSharePct;
  const objective = report.totalKwh === null ? null : report.totalKwh * (1 - OBJECTIVE_REDUCTION);
  const objectiveDaily = report.dailyAverageKwh === null ? null : report.dailyAverageKwh * (1 - OBJECTIVE_REDUCTION);

  const goTo = (section: SectionId) => {
    document.getElementById(anchorId(section))?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <div>
      <header className="report-hero mb-8 rounded-2xl px-5 py-8 sm:px-8 sm:py-10">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="text-eyebrow uppercase text-ink-subtle">{t('report.eyebrow')}</p>
          <ProvenanceBadge provenance={report.provenance} />
        </div>
        <h1 className="mt-3 max-w-3xl text-[2rem] font-semibold leading-[1.1] tracking-[-0.035em] text-ink sm:text-[2.75rem]">
          {t('report.heroTitle', { month: monthLabel })}
        </h1>
        <p className="mt-4 max-w-2xl text-[1.0625rem] leading-relaxed text-ink-muted">{lead}</p>
        <p className="mt-5 text-xs text-ink-subtle">{t('report.basedOn')}</p>
      </header>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[11.5rem_minmax(0,1fr)]">
        <nav aria-label={t('report.navLabel')} className="report-nav lg:sticky lg:top-24 lg:self-start">
          <ol className="flex gap-1 overflow-x-auto scrollbar-none lg:flex-col">
            {SECTIONS.map((section, index) => (
              <li key={section} className="shrink-0">
                <button
                  type="button"
                  onClick={() => goTo(section)}
                  aria-current={active === section ? 'true' : undefined}
                  className={cn('report-nav-link flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm focus-ring', active === section && 'is-active')}
                >
                  <span className="numeric text-xs text-ink-subtle">{String(index + 1).padStart(2, '0')}</span>
                  <span className="whitespace-nowrap lg:whitespace-normal lg:leading-snug">{t(`report.section.${section}`)}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className="min-w-0 space-y-14">
          <ReportSection id="overview" index={1} title={t('report.section.overview')}>
            <div className="card grid grid-cols-1 gap-6 p-5 sm:grid-cols-[1.4fr_1fr_1fr] sm:gap-0 sm:p-0">
              <div className="sm:p-6">
                <Figure label={t('report.total')} value={report.totalKwh === null ? null : fmt.number(report.totalKwh, 0)} unit={t('unit.kwh')} emphasis note={<ChangeNote changePct={report.changePct} />} />
                {report.previousMonthKwh !== null && (
                  <p className="numeric mt-2 text-xs text-ink-subtle">{t('report.previousValue', { value: fmt.number(report.previousMonthKwh, 0) })}</p>
                )}
              </div>
              <div className="hairline sm:border-l sm:p-6">
                <Figure label={t('report.dailyAverage')} value={report.dailyAverageKwh === null ? null : fmt.number(report.dailyAverageKwh, 1)} unit={t('unit.kwh')} note={t('report.perDay')} />
              </div>
              <div className="hairline sm:border-l sm:p-6">
                <Figure label={t('report.eveningShare')} value={evening === null ? null : fmt.percent(evening, 0)} note={t('report.eveningShareHint')} />
              </div>
            </div>
          </ReportSection>

          <ReportSection id="evolution" index={2} title={t('report.section.evolution')} lead={t('report.evolutionLead')}>
            <div className="card p-4 sm:p-6">
              <TrendChart report={report} />
              {extremes !== null && (
                <dl className="hairline mt-5 grid grid-cols-1 gap-4 border-t pt-5 sm:grid-cols-3">
                  {[
                    { label: t('report.highestMonth'), month: extremes.high.month, value: extremes.high.kwh },
                    { label: t('report.lowestMonth'), month: extremes.low.month, value: extremes.low.kwh },
                    { label: t('report.monthlyAverage'), month: null, value: extremes.average },
                  ].map((row) => (
                    <div key={row.label}>
                      <dt className="text-xs text-ink-subtle">{row.label}</dt>
                      <dd className="mt-1 text-sm text-ink">
                        <span className="numeric font-semibold">{t('unit.kwhValue', { value: fmt.number(row.value, 0) })}</span>
                        {row.month !== null && <span className="text-ink-muted"> · {fmt.monthYear(yearMonthToIso(row.month))}</span>}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </ReportSection>

          <ReportSection id="patterns" index={3} title={t('report.section.patterns')} lead={t('report.patternsLead')}>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <article className="card p-5 sm:p-6">
                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <CalendarDays aria-hidden="true" className="size-4 text-ink-subtle" strokeWidth={1.75} />
                  {t('report.peakDayTitle')}
                </p>
                {report.peakDay === null ? (
                  <p className="mt-3 text-sm text-ink-muted">{t('common.noData')}</p>
                ) : (
                  <>
                    <p className="mt-3 flex items-baseline gap-1.5">
                      <span className="numeric text-[1.75rem] font-semibold leading-none tracking-[-0.03em] text-ink">{fmt.number(report.peakDay.kwh, 1)}</span>
                      <span className="text-sm text-ink-muted">{t('unit.kwh')}</span>
                    </p>
                    <p className="mt-1 text-sm font-medium text-ink">{fmt.date(report.peakDay.date)}</p>
                    <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-muted">
                      {peakRatio === null ? t('report.peakDayBodyPlain') : t('report.peakDayBody', { ratio: fmt.number(peakRatio, 1) })}
                    </p>
                  </>
                )}
              </article>

              <article className="card p-5 sm:p-6">
                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <MoonStar aria-hidden="true" className="size-4 text-ink-subtle" strokeWidth={1.75} />
                  {t('report.eveningTitle')}
                </p>
                {evening === null ? (
                  <p className="mt-3 text-sm text-ink-muted">{t('common.noData')}</p>
                ) : (
                  <>
                    <div className="mt-4 flex h-3 overflow-hidden rounded-full" role="img" aria-label={t('report.eveningBar', { share: fmt.percent(evening, 0) })}>
                      <span className="report-evening-fill h-full" style={{ width: `${String(Math.min(100, Math.max(0, evening)))}%` }} />
                      <span className="h-full flex-1 bg-surface-sunken" />
                    </div>
                    <div className="mt-2 flex justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 text-ink">
                        <span aria-hidden="true" className="report-evening-fill size-2 rounded-full" />
                        <span className="numeric font-semibold">{fmt.percent(evening, 0)}</span> {t('report.eveningWindow')}
                      </span>
                      <span className="numeric text-ink-muted">
                        {fmt.percent(100 - evening, 0)} {t('report.eveningRest')}
                      </span>
                    </div>
                    <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-muted">{t('report.eveningBody')}</p>
                  </>
                )}
              </article>

              <article className="card p-5 sm:p-6 md:col-span-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <Users aria-hidden="true" className="size-4 text-ink-subtle" strokeWidth={1.75} />
                    {t('report.comparisonTitle')}
                  </p>
                  <ProvenanceBadge provenance="estimated" />
                </div>
                {report.neighborhoodMedianKwh === null || report.totalKwh === null ? (
                  <p className="mt-3 text-sm text-ink-muted">{t('report.comparisonUnavailable')}</p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {[
                      { label: t('report.yourHome'), value: report.totalKwh, className: 'bg-primary' },
                      { label: t('report.neighbourhoodMedian'), value: report.neighborhoodMedianKwh, className: 'bg-chart-net' },
                    ].map((row) => {
                      const max = Math.max(report.totalKwh ?? 0, report.neighborhoodMedianKwh ?? 0, 1);
                      return (
                        <div key={row.label} className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                          <span className="truncate text-ink">{row.label}</span>
                          <span className="h-2 rounded-full bg-surface-sunken">
                            <span className={cn('block h-full rounded-full', row.className)} style={{ width: `${String((row.value / max) * 100)}%` }} />
                          </span>
                          <span className="numeric font-semibold text-ink">{t('unit.kwhValue', { value: fmt.number(row.value, 0) })}</span>
                        </div>
                      );
                    })}
                    <p className="text-xs text-ink-muted">{t('report.comparisonNote')}</p>
                  </div>
                )}
              </article>
            </div>
          </ReportSection>

          <ReportSection id="tips" index={4} title={t('report.section.tips')} lead={t('report.tipsDescription')}>
            <ol className="space-y-4">
              {report.tipIds.map((tip, index) => (
                <li key={tip} className="card grid grid-cols-1 gap-5 p-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:p-6">
                  <TipIllustration tip={tip} />
                  <div className="min-w-0">
                    <p className="numeric text-xs text-ink-subtle">{t('report.tipNumber', { index: index + 1, total: report.tipIds.length })}</p>
                    <h3 className="mt-1 text-base font-semibold tracking-[-0.01em] text-ink">{t(`ecoTip.${tip}.title`)}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{t(`ecoTip.${tip}.body`)}</p>
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-lg bg-surface-muted px-3.5 py-3">
                        <p className="text-eyebrow uppercase text-ink-subtle">{t('report.tipWhy')}</p>
                        <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink">{t(`ecoTip.${tip}.why`)}</p>
                      </div>
                      <div className="tip-action rounded-lg px-3.5 py-3">
                        <p className="text-eyebrow uppercase text-primary">{t('report.tipAction')}</p>
                        <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink">{t(`ecoTip.${tip}.action`)}</p>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </ReportSection>

          <ReportSection id="next" index={5} title={t('report.section.next')} lead={t('report.nextLead')}>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <article className="report-objective card p-5 sm:p-6">
                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Target aria-hidden="true" className="size-4 text-primary" strokeWidth={1.9} />
                  {t('report.objectiveTitle')}
                </p>
                {objective === null ? (
                  <p className="mt-3 text-sm text-ink-muted">{t('report.objectiveUnavailable')}</p>
                ) : (
                  <>
                    <p className="mt-3 flex items-baseline gap-1.5">
                      <span className="text-sm text-ink-muted">{t('report.objectiveAbout')}</span>
                      <span className="numeric text-[2.25rem] font-semibold leading-none tracking-[-0.035em] text-ink">{fmt.number(objective, 0)}</span>
                      <span className="text-sm text-ink-muted">{t('unit.kwh')}</span>
                    </p>
                    <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-muted">
                      {objectiveDaily === null
                        ? t('report.objectiveBodyPlain', { pct: fmt.percent(OBJECTIVE_REDUCTION * 100, 0), month: monthLabel })
                        : t('report.objectiveBody', { pct: fmt.percent(OBJECTIVE_REDUCTION * 100, 0), month: monthLabel, daily: fmt.number(objectiveDaily, 1) })}
                    </p>
                  </>
                )}
                <p className="mt-4 text-xs text-ink-subtle">{t('report.objectiveNote')}</p>
              </article>

              <article className="card p-5 sm:p-6">
                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <ListChecks aria-hidden="true" className="size-4 text-ink-subtle" strokeWidth={1.75} />
                  {t('report.planTitle')}
                </p>
                <ol className="mt-3 space-y-2.5">
                  {report.tipIds.slice(0, 3).map((tip, index) => (
                    <li key={tip} className="flex items-start gap-2.5 text-sm text-ink">
                      <span className="numeric mt-px grid size-5 shrink-0 place-items-center rounded-full bg-primary-soft text-[0.6875rem] font-semibold text-primary">{index + 1}</span>
                      <span>{t(`ecoTip.${tip}.action`)}</span>
                    </li>
                  ))}
                </ol>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" icon={ArrowRight} onClick={() => navigate('consumption', 'daily')}>
                    {t('report.followCta')}
                  </Button>
                  {report.tipIds.includes('explore_solar') && (
                    <Button variant="ghost" size="sm" icon={Sun} onClick={() => navigate('advisor')}>
                      {t('report.solarCta')}
                    </Button>
                  )}
                </div>
              </article>
            </div>
          </ReportSection>

          <InlineAlert tone="estimated">{t('report.honestyNote')}</InlineAlert>
        </div>
      </div>
    </div>
  );
}

export function EnergyReportPage({ user, navigate }: PageProps) {
  const { t } = useT();
  const houseId = user.houseId ?? '';
  const report = useDataQuery(`report:${houseId}`, (s) => s.getMonthlyEnergyReport(houseId), { enabled: user.houseId !== null });

  if (user.houseId === null) return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;

  return (
    <QueryBoundary query={report} loadingLines={8}>
      {(data) => <ReportBody report={data} navigate={navigate} />}
    </QueryBoundary>
  );
}
