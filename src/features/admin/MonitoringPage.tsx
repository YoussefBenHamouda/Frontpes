import { Activity, Boxes, Cpu, Database, Network, ShieldCheck, type LucideIcon } from 'lucide-react';
import type { PlatformServiceId } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { HealthBadge, ProvenanceBadge } from '@/components/ui/Badges';
import { PageHeader } from '@/components/ui/Card';
import { InlineAlert, QueryBoundary } from '@/components/ui/Feedback';
import { HEALTH_SPEC } from '@/components/ui/tones';

const SERVICE_ICON: Readonly<Record<PlatformServiceId, LucideIcon>> = {
  feeder_service: Activity,
  graph_neo4j: Network,
  qdrant_cases_index: Database,
  detector_v4: Cpu,
  approvals_engine: ShieldCheck,
};

const REFRESH_MS = 15_000;

export function MonitoringPage(_props: PageProps) {
  const { t, loc, fmt } = useT();
  const health = useDataQuery('service-health', (s) => s.listServiceHealth(), { refreshIntervalMs: REFRESH_MS });

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('monitoring.title')}
        description={t('monitoring.description')}
        actions={
          <span className="flex items-center gap-2 text-sm text-ink-muted" aria-live="polite">
            <span className="relative inline-flex size-2.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" />
              <span className="relative inline-flex size-2.5 rounded-full bg-success" />
            </span>
            {t('monitoring.live', { seconds: REFRESH_MS / 1000 })}
          </span>
        }
      />
      <QueryBoundary query={health} loadingLines={6}>
        {(services) => {
          const degraded = services.filter((service) => service.status !== 'operational').length;
          return (
            <>
              <InlineAlert tone={degraded === 0 ? 'normal' : 'ai_anomaly'} icon={degraded === 0 ? HEALTH_SPEC.operational.icon : HEALTH_SPEC.degraded.icon} className="mb-5">
                {degraded === 0 ? t('monitoring.allOperational') : t('monitoring.someDegraded', { count: degraded })}
              </InlineAlert>
              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {services.map((service) => {
                  const Icon = SERVICE_ICON[service.serviceId];
                  return (
                    <li key={service.serviceId} data-tone={HEALTH_SPEC[service.status].tone} className="card tone-border flex flex-col gap-4 border-l-4 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                            <Icon aria-hidden="true" className="size-5" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-ink">{t(`service.${service.serviceId}`)}</p>
                            <p className="truncate text-xs text-ink-muted">{t(`service.${service.serviceId}.role`)}</p>
                          </div>
                        </div>
                        <HealthBadge status={service.status} />
                      </div>
                      <dl className="grid grid-cols-2 gap-3 text-sm">
                        <div>
                          <dt className="text-xs text-ink-muted">{t('monitoring.latency')}</dt>
                          <dd className="font-semibold tabular-nums text-ink">
                            {service.latencyP95Ms === null ? t('common.noData') : t('unit.msValue', { value: fmt.number(service.latencyP95Ms, 0) })}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-muted">{t('monitoring.uptime')}</dt>
                          <dd className="font-semibold tabular-nums text-ink">
                            {service.uptime30dPct === null ? t('common.noData') : fmt.percent(service.uptime30dPct, 2)}
                          </dd>
                        </div>
                      </dl>
                      {service.message !== null && <p className="text-sm text-ink">{loc(service.message)}</p>}
                      <div className="mt-auto flex items-center justify-between gap-2 text-xs text-ink-subtle">
                        <span>{t('monitoring.checked', { time: fmt.time(service.lastCheckedAt) })}</span>
                        <ProvenanceBadge provenance={service.provenance} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-subtle">
                <Boxes aria-hidden="true" className="size-3.5" />
                {t('monitoring.note')}
              </p>
            </>
          );
        }}
      </QueryBoundary>
    </div>
  );
}
