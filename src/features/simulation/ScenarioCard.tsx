import { useState } from 'react';
import { ArrowRight, Siren, Zap } from 'lucide-react';
import type { DemoUser, FaultScenarioId } from '@/types';
import type { AppSection } from '@/app/navigation';
import { useDataQuery, useMutation } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { selectPushToast, useToastStore } from '@/store/useToastStore';
import { NodeStateBadge, PriorityBadge } from '@/components/ui/Badges';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { InlineAlert, QueryBoundary } from '@/components/ui/Feedback';
import { Field, Select } from '@/components/ui/Form';

export function ScenarioCard({
  user,
  navigate,
}: {
  readonly user: DemoUser;
  readonly navigate: (section: AppSection, param?: string | null) => void;
}) {
  const { t, loc, fmt } = useT();
  const pushToast = useToastStore(selectPushToast);
  const scenarios = useDataQuery('scenarios', (s) => s.listFaultScenarios());
  const triggered = useDataQuery('scenarios:triggered', (s) => s.listTriggeredScenarios());
  const [selected, setSelected] = useState<FaultScenarioId>('transformer_overload');
  const trigger = useMutation((service, id: FaultScenarioId) => service.triggerFaultScenario(user.id, id));
  const targetSection: AppSection = user.role === 'supervisor' ? 'incidents' : 'pipeline';

  const run = async () => {
    const result = await trigger.run(selected);
    if (result !== undefined) pushToast(t('scenario.triggered', { id: result.incidentId }), 'primary');
  };

  return (
    <Card title={t('scenario.title')} icon={Siren} description={t('scenario.description')}>
      <QueryBoundary query={scenarios}>
        {(list) => {
          const scenario = list.find((item) => item.id === selected);
          return (
            <div className="space-y-4">
              <Field label={t('scenario.select')}>
                {({ id }) => (
                  <Select id={id} value={selected} onChange={setSelected} options={list.map((item) => ({ value: item.id, label: loc(item.name) }))} />
                )}
              </Field>
              {scenario !== undefined && (
                <div className="rounded-xl border border-line bg-surface-muted p-4">
                  <p className="text-sm text-ink">{loc(scenario.description)}</p>
                  <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-ink-muted">{t('scenario.resultingState')}</dt>
                      <dd className="mt-1">
                        <NodeStateBadge state={scenario.resultingState} />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-muted">{t('scenario.expectedPriority')}</dt>
                      <dd className="mt-1">
                        <PriorityBadge priority={scenario.expectedPriority} />
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
              {trigger.error !== null && <InlineAlert tone="confirmed_fault">{t('scenario.failed')}</InlineAlert>}
              <Button variant="danger" icon={Zap} onClick={() => void run()} loading={trigger.pending} className="w-full sm:w-auto">
                {t('scenario.trigger')}
              </Button>
            </div>
          );
        }}
      </QueryBoundary>

      <div className="mt-6">
        <h3 className="mb-2 text-sm font-semibold text-ink">{t('scenario.recent')}</h3>
        {(triggered.data ?? []).length === 0 ? (
          <p className="text-sm text-ink-muted">{t('scenario.none')}</p>
        ) : (
          <ul className="divide-y divide-line-subtle rounded-lg border border-line">
            {(triggered.data ?? []).map((item) => {
              const def = scenarios.data?.find((s) => s.id === item.scenarioId);
              return (
                <li key={item.instanceId}>
                  <button
                    type="button"
                    onClick={() => navigate(targetSection, item.incidentId)}
                    className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-muted focus-ring"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{def === undefined ? item.scenarioId : loc(def.name)}</span>
                      <span className="block text-xs text-ink-muted">
                        {item.instanceId} · {item.incidentId} · {fmt.relative(item.triggeredAt, Date.now())}
                      </span>
                    </span>
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}
