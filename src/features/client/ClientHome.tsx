import { ArrowRight, CalendarDays, FileText, LifeBuoy, Megaphone, Sun, Zap } from 'lucide-react';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { ProvenanceBadge, RegionalStatusBadge, RequestStatusBadge } from '@/components/ui/Badges';
import { Button } from '@/components/ui/Button';
import { Card, KpiTile } from '@/components/ui/Card';
import { EmptyState, LoadingBlock, QueryBoundary } from '@/components/ui/Feedback';
import { ConsumptionChart } from './ConsumptionChart';
import { greetingKey } from './clientUtils';

function Delta({ value }: { readonly value: number | null }) {
  const { t, fmt } = useT();
  if (value === null) return <span>{t('common.noComparison')}</span>;
  return (
    <span className={cn('font-medium', value > 0 ? 'text-warning-ink' : 'text-success-ink')}>
      {t(value > 0 ? 'client.deltaUp' : 'client.deltaDown', { value: fmt.percent(Math.abs(value)) })}
    </span>
  );
}

export function ClientHome({ user, navigate }: PageProps) {
  const { t, fmt } = useT();
  const houseId = user.houseId ?? '';
  const regionId = user.regionId ?? '';
  const enabled = user.houseId !== null;
  const kpis = useDataQuery(`kpis:${houseId}`, (s) => s.getClientKpis(houseId), { enabled, refreshIntervalMs: 60_000 });
  const region = useDataQuery(`region:${regionId}`, (s) => s.getRegionalStatus(regionId), { enabled: user.regionId !== null, refreshIntervalMs: 60_000 });
  const today = useDataQuery(`consumption:${houseId}:daily`, (s) => s.getConsumptionSeries(houseId, 'daily'), { enabled, refreshIntervalMs: 300_000 });
  const requests = useDataQuery(`requests:${user.id}`, (s) => s.listClientRequests({ clientUserId: user.id }));
  const firstName = user.fullName.split(' ')[0] ?? user.fullName;
  const latest = requests.data?.[0];

  if (!enabled) {
    return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;
  }

  return (
    <div className="space-y-5">
      <section className="card overflow-hidden">
        <div className="flex flex-col gap-5 bg-primary-soft px-5 py-6 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium text-primary">{t(greetingKey(Date.now()))}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{t('client.welcome', { name: firstName })}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {region.data !== undefined ? (
                <RegionalStatusBadge level={region.data.level} regionName={region.data.regionName} />
              ) : (
                <span className="skeleton inline-block h-6 w-36 rounded-full" aria-hidden="true" />
              )}
              <span className="text-xs text-ink-muted">{t('client.meterLabel', { house: houseId })}</span>
            </div>
          </div>
          <Button variant="danger" icon={Megaphone} onClick={() => navigate('assistance')} className="w-full sm:w-auto sm:self-start lg:self-center">
            {t('client.reportProblem')}
          </Button>
        </div>
        <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-2">
          <div className="bg-surface">
            {kpis.data === undefined ? (
              <LoadingBlock lines={2} className="p-5" />
            ) : (
              <KpiTile
                bare
                label={t('client.todayConsumption')}
                icon={Zap}
                value={kpis.data.todayKwh === null ? null : fmt.number(kpis.data.todayKwh, 1)}
                unit={t('unit.kwh')}
                emptyLabel={t('common.noData')}
                badge={<ProvenanceBadge provenance={kpis.data.provenance} />}
                hint={<Delta value={kpis.data.todayVsYesterdayPct} />}
              />
            )}
          </div>
          <div className="bg-surface">
            {kpis.data === undefined ? (
              <LoadingBlock lines={2} className="p-5" />
            ) : (
              <KpiTile
                bare
                label={t('client.weekConsumption')}
                icon={CalendarDays}
                value={kpis.data.weekKwh === null ? null : fmt.number(kpis.data.weekKwh, 1)}
                unit={t('unit.kwh')}
                emptyLabel={t('common.noData')}
                badge={<ProvenanceBadge provenance={kpis.data.provenance} />}
                hint={<Delta value={kpis.data.weekVsPreviousPct} />}
              />
            )}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title={t('client.todayChartTitle')}
          description={t('client.todayChartDescription')}
          actions={
            <Button size="sm" variant="ghost" icon={ArrowRight} onClick={() => navigate('consumption')}>
              {t('client.seeDetails')}
            </Button>
          }
        >
          <QueryBoundary query={today}>{(series) => <ConsumptionChart series={series} height={220} />}</QueryBoundary>
        </Card>

        <div className="flex flex-col gap-5">
          <Card title={t('client.latestRequest')} icon={LifeBuoy}>
            {requests.data === undefined ? (
              <LoadingBlock lines={2} />
            ) : latest === undefined ? (
              <p className="text-sm text-ink-muted">{t('client.noRequestsYet')}</p>
            ) : (
              <button type="button" onClick={() => navigate('assistance')} className="w-full rounded-lg text-left focus-ring">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">{t(`requestCategory.${latest.category}`)}</span>
                  <RequestStatusBadge status={latest.status} />
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  {latest.id} · {fmt.relative(latest.updatedAt, Date.now())}
                </p>
                {latest.supervisorNote !== null && (
                  <p className="mt-2 line-clamp-2 rounded-md bg-surface-muted px-2.5 py-2 text-sm text-ink">{latest.supervisorNote}</p>
                )}
              </button>
            )}
          </Card>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <button type="button" onClick={() => navigate('advisor')} className="card flex items-center gap-3 p-4 text-left transition-colors hover:border-primary focus-ring">
              <span data-tone="prosumer_exporting" className="tone-solid inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-brand-forest">
                <Sun aria-hidden="true" className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-ink">{t('nav.advisor')}</span>
                <span className="block text-sm text-ink-muted">{t('client.advisorTeaser')}</span>
              </span>
            </button>
            <button type="button" onClick={() => navigate('report')} className="card flex items-center gap-3 p-4 text-left transition-colors hover:border-primary focus-ring">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <FileText aria-hidden="true" className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-ink">{t('nav.report')}</span>
                <span className="block text-sm text-ink-muted">{t('client.reportTeaser')}</span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
