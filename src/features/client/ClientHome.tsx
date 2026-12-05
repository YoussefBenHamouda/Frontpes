import { useState, type ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, CircleCheck, Clock3, LifeBuoy, MapPin, Megaphone, Radio } from 'lucide-react';
import type { ClientKpis, ClientRequest, ConsumptionView } from '@/types';
import { CONSUMPTION_VIEWS } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { ProvenanceBadge, RegionalStatusBadge, RequestStatusBadge } from '@/components/ui/Badges';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Form';
import { EmptyState, LoadingBlock, QueryBoundary } from '@/components/ui/Feedback';
import { IsoHouse } from './house/IsoHouse';
import { TimelineChart } from './consumption/TimelineChart';
import { greetingKey } from './clientUtils';

function Delta({ value, className }: { readonly value: number | null; readonly className?: string }) {
  const { t, fmt } = useT();
  if (value === null) return <span className={cn('text-ink-subtle', className)}>{t('common.noComparison')}</span>;
  return (
    <span className={cn('numeric font-medium', value > 0 ? 'text-warning-ink' : 'text-success-ink', className)}>
      {t(value > 0 ? 'client.deltaUp' : 'client.deltaDown', { value: fmt.percent(Math.abs(value)) })}
    </span>
  );
}

interface StatProps {
  readonly label: string;
  readonly value: string | null;
  readonly unit?: string;
  readonly footnote: ReactNode;
  readonly onOpen: () => void;
  readonly openLabel: string;
}

function Stat({ label, value, unit, footnote, onOpen, openLabel }: StatProps) {
  const { t } = useT();
  return (
    <button type="button" onClick={onOpen} className="group flex min-w-0 flex-col items-start gap-1.5 bg-surface px-5 py-4 text-left transition-colors hover:bg-surface-hover focus-ring">
      <span className="flex w-full items-center justify-between gap-2 text-[0.8125rem] font-medium text-ink-muted">
        {label}
        <ArrowUpRight aria-hidden="true" className="size-3.5 text-ink-subtle opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </span>
      {value === null ? (
        <span className="text-sm text-ink-subtle">{t('common.noData')}</span>
      ) : (
        <span className="flex items-baseline gap-1">
          <span className="numeric text-[1.375rem] font-semibold leading-7 tracking-[-0.02em] text-ink">{value}</span>
          {unit !== undefined && <span className="text-xs font-medium text-ink-subtle">{unit}</span>}
        </span>
      )}
      <span className="text-xs">{footnote}</span>
      <span className="sr-only">{openLabel}</span>
    </button>
  );
}

/** Totals shown on Home all come from the consumption series (one source, one rounding). */
interface HomeTotals {
  readonly daily: number | null;
  readonly weekly: number | null;
  readonly monthly: number | null;
}

function KpiStrip({ kpis, totals, peakLabel, onOpen }: { readonly kpis: ClientKpis; readonly totals: HomeTotals; readonly peakLabel: string | null; readonly onOpen: (view: ConsumptionView) => void }) {
  const { t, fmt } = useT();
  const open = t('home.openInConsumption');
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
      <Stat
        label={t('client.todayConsumption')}
        value={totals.daily === null ? null : fmt.number(totals.daily, 1)}
        unit={t('unit.kwh')}
        footnote={<Delta value={kpis.todayVsYesterdayPct} />}
        onOpen={() => onOpen('daily')}
        openLabel={open}
      />
      <Stat
        label={t('client.weekConsumption')}
        value={totals.weekly === null ? null : fmt.number(totals.weekly, 1)}
        unit={t('unit.kwh')}
        footnote={<Delta value={kpis.weekVsPreviousPct} />}
        onOpen={() => onOpen('weekly')}
        openLabel={open}
      />
      <Stat
        label={t('consumption.total.monthly')}
        value={totals.monthly === null ? null : fmt.number(totals.monthly, 1)}
        unit={t('unit.kwh')}
        footnote={<span className="text-ink-subtle">{t('home.monthFootnote')}</span>}
        onOpen={() => onOpen('monthly')}
        openLabel={open}
      />
      <Stat
        label={t('home.peakToday')}
        value={peakLabel}
        footnote={<span className="text-ink-subtle">{t('home.peakFootnote')}</span>}
        onOpen={() => onOpen('daily')}
        openLabel={open}
      />
    </div>
  );
}

function RequestRow({ request, onOpen }: { readonly request: ClientRequest; readonly onOpen: () => void }) {
  const { t, fmt } = useT();
  return (
    <li>
      <button type="button" onClick={onOpen} className="group flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-surface-hover focus-ring">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{t(`requestCategory.${request.category}`)}</span>
          <span className="numeric block text-xs text-ink-subtle">
            {request.id} · {fmt.relative(request.updatedAt, Date.now())}
          </span>
        </span>
        <RequestStatusBadge status={request.status} />
        <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5" />
      </button>
    </li>
  );
}

export function ClientHome({ user, navigate }: PageProps) {
  const { t, fmt } = useT();
  const [view, setView] = useState<ConsumptionView>('daily');
  const houseId = user.houseId ?? '';
  const regionId = user.regionId ?? '';
  const enabled = user.houseId !== null;
  const kpis = useDataQuery(`kpis:${houseId}`, (s) => s.getClientKpis(houseId), { enabled, refreshIntervalMs: 60_000 });
  const region = useDataQuery(`region:${regionId}`, (s) => s.getRegionalStatus(regionId), { enabled: user.regionId !== null, refreshIntervalMs: 60_000 });
  const series = useDataQuery(`consumption:${houseId}:${view}`, (s) => s.getConsumptionSeries(houseId, view), { enabled, refreshIntervalMs: 300_000 });
  const today = useDataQuery(`consumption:${houseId}:daily`, (s) => s.getConsumptionSeries(houseId, 'daily'), { enabled, refreshIntervalMs: 300_000 });
  const week = useDataQuery(`consumption:${houseId}:weekly`, (s) => s.getConsumptionSeries(houseId, 'weekly'), { enabled, refreshIntervalMs: 300_000 });
  const month = useDataQuery(`consumption:${houseId}:monthly`, (s) => s.getConsumptionSeries(houseId, 'monthly'), { enabled, refreshIntervalMs: 300_000 });
  const requests = useDataQuery(`requests:${user.id}`, (s) => s.listClientRequests({ clientUserId: user.id }));
  const firstName = user.fullName.split(' ')[0] ?? user.fullName;

  if (!enabled) return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;

  const openRequests = (requests.data ?? []).filter((request) => request.status !== 'resolved');
  const recent = (requests.data ?? []).slice(0, 3);
  const regionDisturbed = region.data !== undefined && region.data.level !== 'normal';
  const needsAttention = openRequests.length > 0 || regionDisturbed;
  const todayPeak = today.data?.peak ?? null;
  const peakLabel = todayPeak === null ? null : fmt.hour(todayPeak.start);
  const openConsumption = (next: ConsumptionView) => navigate('consumption', next);
  const totals: HomeTotals = { daily: today.data?.totalKwh ?? null, weekly: week.data?.totalKwh ?? null, monthly: month.data?.totalKwh ?? null };
  const headerTotal = totals[view];

  return (
    <div className="space-y-6">
      {/* Context header: who, where, meter status, attention. */}
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="text-eyebrow uppercase text-ink-subtle">
            {t(greetingKey(Date.now()))} · <time dateTime={new Date().toISOString()}>{fmt.date(new Date().toISOString())}</time>
          </p>
          <h1 className="mt-1.5 text-[1.75rem] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-display">{t('client.welcome', { name: firstName })}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.8125rem] text-ink-muted">
            <span className="flex items-center gap-1.5">
              <MapPin aria-hidden="true" className="size-3.5 text-ink-subtle" />
              {t('home.location')}
            </span>
            <span className="flex items-center gap-1.5">
              <span data-tone="normal" className="tone-dot" aria-hidden="true" />
              <Radio aria-hidden="true" className="size-3.5 text-ink-subtle" />
              {t('home.meterConnected', { house: houseId })}
            </span>
            {region.data !== undefined && <RegionalStatusBadge level={region.data.level} regionName={region.data.regionName} />}
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate('assistance')}
          className={cn(
            'flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-left text-sm transition-colors focus-ring',
            needsAttention ? 'border-line bg-surface hover:bg-surface-hover' : 'border-transparent text-ink-muted hover:bg-surface-hover',
          )}
        >
          {needsAttention ? (
            <span data-tone="under_investigation" className="tone-text flex items-center gap-2 font-medium">
              <Clock3 aria-hidden="true" className="size-4" />
              {openRequests.length > 0 ? t('home.attentionRequests', { count: openRequests.length }) : t('home.attentionRegion')}
            </span>
          ) : (
            <span data-tone="normal" className="tone-text flex items-center gap-2 font-medium">
              <CircleCheck aria-hidden="true" className="size-4" />
              {t('home.allClear')}
            </span>
          )}
        </button>
      </header>

      {/* Main composition: the house (→ Green Advisor) next to the consumption chart (→ Consumption). */}
      <section className="card grid overflow-hidden lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]" aria-label={t('home.compositionLabel')}>
        <button
          type="button"
          onClick={() => navigate('advisor')}
          className="house-stage group relative flex min-h-64 flex-col justify-between p-5 text-left focus-ring lg:min-h-0 lg:border-r lg:border-line"
        >
          <span className="relative z-10 flex items-center justify-between gap-2">
            <span className="text-eyebrow uppercase text-ink-subtle">{t('home.yourHome')}</span>
          </span>
          <span className="relative -mx-2 my-2 block transition-transform duration-500 ease-fluid group-hover:-translate-y-1 motion-reduce:transform-none">
            <IsoHouse variant="compact" ghostCapacityKwp={5} title={t('home.houseAlt')} />
          </span>
          <span className="relative z-10 flex items-end justify-between gap-3">
            <span className="min-w-0">
              <span className="block text-[0.9375rem] font-semibold text-ink">{t('home.solarPrompt')}</span>
              <span className="mt-0.5 block text-[0.8125rem] text-ink-muted">{t('home.solarPromptBody')}</span>
            </span>
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink-muted transition-colors group-hover:border-transparent group-hover:bg-primary group-hover:text-primary-fg">
              <ArrowRight aria-hidden="true" className="size-4" />
            </span>
          </span>
        </button>

        <div className="flex min-w-0 flex-col p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[0.9375rem] font-semibold text-ink">{t(`home.chartTitle.${view}`)}</h2>
              <div className="mt-1 flex items-baseline gap-1.5">
                {headerTotal === null ? (
                  <span className="skeleton inline-block h-8 w-28" aria-hidden="true" />
                ) : (
                  <>
                    <span className="numeric text-[2rem] font-semibold leading-9 tracking-[-0.03em] text-ink">{fmt.number(headerTotal, 1)}</span>
                    <span className="text-sm font-medium text-ink-subtle">{t('unit.kwh')}</span>
                  </>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ProvenanceBadge provenance="measured" />
              <Segmented
                ariaLabel={t('consumption.viewLabel')}
                value={view}
                onChange={setView}
                options={CONSUMPTION_VIEWS.map((value) => ({ value, label: t(`home.range.${value}`) }))}
              />
            </div>
          </div>
          <div
            className="mt-4 flex-1 cursor-pointer"
            onClick={() => openConsumption(view)}
            title={t('home.openInConsumption')}
          >
            <QueryBoundary query={series} loadingLines={5}>
              {(data) => <TimelineChart series={data} height={232} compact />}
            </QueryBoundary>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-subtle">
            <span>{t('home.chartCaption')}</span>
            <button type="button" onClick={() => openConsumption(view)} className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-1.5 font-medium text-primary hover:underline focus-ring">
              {t('home.exploreConsumption')}
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section aria-labelledby="home-kpis">
          <h2 id="home-kpis" className="mb-3 text-eyebrow uppercase text-ink-subtle">
            {t('home.kpisTitle')}
          </h2>
          {kpis.data === undefined ? <LoadingBlock lines={3} /> : <KpiStrip kpis={kpis.data} totals={totals} peakLabel={peakLabel} onOpen={openConsumption} />}
        </section>

        <section aria-labelledby="home-assistance" className="min-w-0">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="home-assistance" className="text-eyebrow uppercase text-ink-subtle">
              {t('home.assistanceTitle')}
            </h2>
            <Button size="sm" variant="ghost" icon={Megaphone} onClick={() => navigate('assistance')}>
              {t('client.reportProblem')}
            </Button>
          </div>
          <div className="rounded-xl border border-line bg-surface p-1.5">
            {requests.data === undefined ? (
              <LoadingBlock lines={2} className="p-3" />
            ) : recent.length === 0 ? (
              <div className="flex items-center gap-3 px-3 py-4 text-sm text-ink-muted">
                <LifeBuoy aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" />
                {t('client.noRequestsYet')}
              </div>
            ) : (
              <ul>
                {recent.map((request) => (
                  <RequestRow key={request.id} request={request} onOpen={() => navigate('assistance', request.id)} />
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
