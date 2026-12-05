import { useState } from 'react';
import { Gauge, Info, TrendingUp } from 'lucide-react';
import type { ConsumptionView } from '@/types';
import { CONSUMPTION_VIEWS } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { ProvenanceBadge } from '@/components/ui/Badges';
import { Card, KpiTile, PageHeader } from '@/components/ui/Card';
import { EmptyState, InlineAlert, QueryBoundary } from '@/components/ui/Feedback';
import { Segmented } from '@/components/ui/Form';
import { ConsumptionChart } from './ConsumptionChart';

export function ConsumptionPage({ user }: PageProps) {
  const { t, fmt } = useT();
  const [view, setView] = useState<ConsumptionView>('daily');
  const houseId = user.houseId ?? '';
  const series = useDataQuery(`consumption:${houseId}:${view}`, (s) => s.getConsumptionSeries(houseId, view), {
    enabled: user.houseId !== null,
    refreshIntervalMs: 300_000,
  });

  if (user.houseId === null) return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;

  const peakLabel = (iso: string, bucket: 'hour' | 'day' | 'month' | 'year'): string =>
    bucket === 'hour' ? t('consumption.peakHourAt', { time: fmt.hour(iso) }) : t('consumption.peakDayOn', { date: fmt.date(iso) });

  return (
    <div>
      <PageHeader
        title={t('consumption.title')}
        description={t('consumption.description')}
        actions={
          <Segmented
            ariaLabel={t('consumption.viewLabel')}
            value={view}
            onChange={setView}
            options={CONSUMPTION_VIEWS.map((value) => ({ value, label: t(`consumption.view.${value}`) }))}
          />
        }
      />
      <QueryBoundary query={series} loadingLines={6}>
        {(data) => (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <KpiTile
                label={t(`consumption.total.${view}`)}
                icon={Gauge}
                value={data.totalKwh === null ? null : fmt.number(data.totalKwh, 1)}
                unit={t('unit.kwh')}
                emptyLabel={t('common.noData')}
                badge={<ProvenanceBadge provenance="measured" />}
              />
              <KpiTile
                label={t(data.bucket === 'hour' ? 'consumption.averagePerHour' : 'consumption.averagePerDay')}
                value={data.averageKwh === null ? null : fmt.number(data.averageKwh, 2)}
                unit={t('unit.kwh')}
                emptyLabel={t('common.noData')}
              />
              <KpiTile
                label={t('consumption.peak')}
                icon={TrendingUp}
                value={data.peak === null ? null : fmt.number(data.peak.kwh, 2)}
                unit={t('unit.kwh')}
                emptyLabel={t('consumption.noPeakYet')}
                hint={
                  data.peak === null
                    ? undefined
                    : `${peakLabel(data.peak.start, data.peak.bucket)} · ${t('consumption.peakShare', { value: fmt.percent(data.peak.shareOfTotalPct) })}`
                }
              />
            </div>
            <Card
              title={t(`consumption.chartTitle.${view}`)}
              description={t('consumption.chartDescription')}
              actions={<ProvenanceBadge provenance="measured" />}
            >
              <ConsumptionChart series={data} height={300} />
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                <span className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="inline-block size-2.5 rounded-sm bg-chart-load" />
                  {t('consumption.legendEnergy')}
                </span>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="inline-block size-2.5 rounded-sm bg-state-anomaly" />
                  {t('consumption.legendPeak')}
                </span>
                {data.points.some((point) => point.kwh === null) && <span>{t('consumption.futureNote')}</span>}
              </div>
            </Card>
            {data.peak !== null && data.peak.bucket === 'hour' && (
              <InlineAlert tone="ai_anomaly" icon={TrendingUp}>
                {t('consumption.peakCallout', { time: fmt.hour(data.peak.start), value: fmt.number(data.peak.kwh, 2) })}
              </InlineAlert>
            )}
            <InlineAlert tone="estimated" icon={Info}>
              {t('consumption.honestyNote')}
            </InlineAlert>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}
