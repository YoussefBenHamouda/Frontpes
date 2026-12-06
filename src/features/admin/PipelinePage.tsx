import { useMemo } from 'react';
import { ChevronRight, Clock, Workflow } from 'lucide-react';
import type { AgentPipelineRun, Incident } from '@/types';
import { PIPELINE_STEPS } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { IncidentStatusBadge, PriorityBadge, ProvenanceBadge } from '@/components/ui/Badges';
import { Card, PageHeader } from '@/components/ui/Card';
import { EmptyState, QueryBoundary } from '@/components/ui/Feedback';
import { PIPELINE_STATUS_SPEC } from '@/components/ui/tones';

function PipelineRunView({ run }: { readonly run: AgentPipelineRun }) {
  const { t, loc, fmt } = useT();
  const maxDuration = Math.max(1, ...run.steps.map((step) => step.durationMs ?? 0));
  return (
    <div className="space-y-5">
      <ol className="grid grid-cols-1 gap-x-6 gap-y-5 md:grid-cols-4" aria-label={t('pipeline.stepsAria')}>
        {PIPELINE_STEPS.map((stepName, index) => {
          const step = run.steps.find((candidate) => candidate.step === stepName);
          const status = step?.status ?? 'pending';
          const spec = PIPELINE_STATUS_SPEC[status];
          const Icon = spec.icon;
          return (
            <li key={stepName} className="relative">
              <div data-tone={spec.tone} className="tone-border h-full border-t-2 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink-subtle">{t('pipeline.stepNumber', { value: index + 1 })}</span>
                  <span className="tone-badge">
                    <Icon aria-hidden="true" className={cn('size-3.5', status === 'running' && 'animate-spin')} />
                    {t(`pipelineStatus.${status}`)}
                  </span>
                </div>
                <p className="mt-2 font-semibold text-ink">{t(`pipelineStep.${stepName}`)}</p>
                <p className="mt-1 text-xs text-ink-muted">{step === undefined ? t('common.noData') : loc(step.detail)}</p>
                <dl className="mt-3 grid grid-cols-2 gap-1 text-xs">
                  <dt className="text-ink-muted">{t('pipeline.duration')}</dt>
                  <dd className="text-end font-semibold numeric text-ink">
                    {step?.durationMs === null || step?.durationMs === undefined ? '—' : t('unit.msValue', { value: fmt.number(step.durationMs, 0) })}
                  </dd>
                  <dt className="text-ink-muted">{t('pipeline.version')}</dt>
                  <dd className="truncate text-end font-mono text-ink">{step?.componentVersion ?? '—'}</dd>
                </dl>
              </div>
              {index < PIPELINE_STEPS.length - 1 && (
                <ChevronRight aria-hidden="true" className="absolute -end-5 top-1/2 z-10 hidden size-4 -translate-y-1/2 text-ink-subtle md:block rtl:-scale-x-100" />
              )}
            </li>
          );
        })}
      </ol>

      <div>
        <h3 className="mb-2 text-sm font-semibold text-ink">{t('pipeline.timingTitle')}</h3>
        <ul className="space-y-2">
          {run.steps.map((step) => (
            <li key={step.step} className="grid grid-cols-[9rem_1fr_4.5rem] items-center gap-3 text-sm">
              <span className="truncate text-ink-muted">{t(`pipelineStep.${step.step}`)}</span>
              <span className="h-2.5 rounded-full bg-surface-sunken" aria-hidden="true">
                <span className="block h-full rounded-full bg-primary" style={{ width: `${(((step.durationMs ?? 0) / maxDuration) * 100).toString()}%` }} />
              </span>
              <span className="text-end font-semibold numeric text-ink">{step.durationMs === null ? '—' : t('unit.msValue', { value: fmt.number(step.durationMs, 0) })}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 flex items-center gap-1.5 text-sm text-ink">
          <Clock aria-hidden="true" className="size-4 text-ink-muted" />
          {t('pipeline.total', { value: run.totalDurationMs === null ? '—' : fmt.number(run.totalDurationMs, 0) })}
        </p>
      </div>
      <p className="text-xs text-ink-subtle">
        {t('pipeline.runMeta', { run: run.runId, time: fmt.dateTime(run.startedAt) })}
      </p>
    </div>
  );
}

export function PipelinePage({ navigate, incidentParam }: PageProps & { readonly incidentParam: string | null }) {
  const { t, loc, fmt } = useT();
  const incidents = useDataQuery('incidents:all', (s) => s.listIncidents({}));
  const list: readonly Incident[] = incidents.data ?? [];
  const selectedId = useMemo(() => {
    if (incidentParam !== null && list.some((incident) => incident.id === incidentParam)) return incidentParam;
    return list[0]?.id ?? null;
  }, [incidentParam, list]);
  const selected = list.find((incident) => incident.id === selectedId);
  const run = useDataQuery(`pipeline:${selectedId ?? ''}`, (s) => s.getAgentPipelineRun(selectedId ?? ''), { enabled: selectedId !== null });

  return (
    <div className="space-y-8">
      <PageHeader title={t('pipeline.title')} description={t('pipeline.description')} />
      <QueryBoundary query={incidents} loadingLines={8}>
        {() =>
          list.length === 0 ? (
            <EmptyState icon={Workflow} title={t('pipeline.emptyTitle')} />
          ) : (
            <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[20rem_minmax(0,1fr)]">
              <Card variant="band" className="self-start" title={t('pipeline.incidents')} bodyClassName="p-1.5 sm:p-2">
                <ul className="max-h-[32rem] space-y-1 overflow-y-auto" aria-label={t('pipeline.incidents')}>
                  {list.map((incident) => {
                    const active = incident.id === selectedId;
                    return (
                      <li key={incident.id}>
                        <button
                          type="button"
                          aria-current={active ? 'true' : undefined}
                          onClick={() => navigate('pipeline', incident.id)}
                          className={cn(
                            'min-h-11 w-full rounded-lg px-3 py-2.5 text-start transition-colors focus-ring',
                            active ? 'bg-primary-soft' : 'hover:bg-surface',
                          )}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-ink">{incident.id}</span>
                            <span className="text-xs text-ink-muted">{fmt.relative(incident.detectedAt, Date.now())}</span>
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-ink-muted">{loc(incident.ai.headline)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Card>
              <Card
                title={selected === undefined ? t('pipeline.title') : t('pipeline.runFor', { id: selected.id })}
                description={selected === undefined ? undefined : loc(selected.ai.headline)}
                actions={
                  selected === undefined ? undefined : (
                    <div className="flex flex-wrap gap-1.5">
                      <PriorityBadge priority={selected.ai.priority} />
                      <IncidentStatusBadge status={selected.status} />
                      <ProvenanceBadge provenance="simulated" />
                    </div>
                  )
                }
              >
                <QueryBoundary query={run} loadingLines={6}>
                  {(data) => <PipelineRunView run={data} />}
                </QueryBoundary>
              </Card>
            </div>
          )
        }
      </QueryBoundary>
    </div>
  );
}
