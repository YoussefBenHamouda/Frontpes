import { useState, type FormEvent } from 'react';
import { BadgeCheck, CircleCheck, Flag, ShieldX, Truck, UserCheck, type LucideIcon } from 'lucide-react';
import type { DecisionKind, DemoUserId, Incident, IncidentStatus, SupervisorDecisionInput } from '@/types';
import { useMutation } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { selectPushToast, useToastStore } from '@/store/useToastStore';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { InlineAlert } from '@/components/ui/Feedback';
import { Field, Switch, TextArea } from '@/components/ui/Form';

const ACTIONS_BY_STATUS: Readonly<Record<IncidentStatus, readonly DecisionKind[]>> = {
  awaiting_decision: ['approve', 'dispatch_inspection', 'reject_override'],
  approved: ['dispatch_inspection', 'resolve', 'reject_override'],
  dispatched: ['resolve'],
  resolved: [],
  rejected: [],
};

const ACTION_META: Readonly<Record<DecisionKind, { readonly icon: LucideIcon; readonly variant: 'primary' | 'secondary' | 'danger' | 'success' }>> = {
  approve: { icon: BadgeCheck, variant: 'primary' },
  dispatch_inspection: { icon: Truck, variant: 'secondary' },
  reject_override: { icon: ShieldX, variant: 'danger' },
  resolve: { icon: CircleCheck, variant: 'success' },
};

export function DecisionBar({ incident, actor }: { readonly incident: Incident; readonly actor: DemoUserId }) {
  const { t } = useT();
  const pushToast = useToastStore(selectPushToast);
  const [selected, setSelected] = useState<DecisionKind | null>(null);
  const [comment, setComment] = useState('');
  const [flagPriority, setFlagPriority] = useState(false);
  const [touched, setTouched] = useState(false);
  const decide = useMutation((service, input: SupervisorDecisionInput) => service.decideIncident(actor, input));
  const actions = ACTIONS_BY_STATUS[incident.status];

  const commentRequired = selected === 'reject_override';
  const commentMissing = commentRequired && comment.trim() === '';

  const reset = () => {
    setSelected(null);
    setComment('');
    setFlagPriority(false);
    setTouched(false);
    decide.reset();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTouched(true);
    if (selected === null || commentMissing) return;
    const trimmed = comment.trim() === '' ? null : comment.trim();
    const input: SupervisorDecisionInput =
      selected === 'reject_override'
        ? { incidentId: incident.id, kind: 'reject_override', comment: comment.trim(), flagAiPriority: flagPriority }
        : { incidentId: incident.id, kind: selected, comment: trimmed };
    const result = await decide.run(input);
    if (result !== undefined) {
      pushToast(t(`decision.toast.${selected}`, { id: incident.id }));
      reset();
    }
  };

  return (
    <Card title={t('decision.title')} icon={UserCheck} description={t('decision.subtitle')}>
      {actions.length === 0 ? (
        <InlineAlert tone="normal" icon={CircleCheck}>
          {t('decision.closed')}
        </InlineAlert>
      ) : (
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <div role="radiogroup" aria-label={t('decision.chooseAction')} className="grid gap-2">
            {actions.map((kind) => {
              const meta = ACTION_META[kind];
              const Icon = meta.icon;
              const active = selected === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setSelected(kind);
                    setTouched(false);
                    decide.reset();
                  }}
                  className={cn(
                    'flex min-h-12 items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-ring',
                    active ? 'border-primary bg-primary-soft' : 'border-line hover:border-line-strong hover:bg-surface-muted',
                  )}
                >
                  <Icon aria-hidden="true" className={cn('mt-0.5 size-5 shrink-0', active ? 'text-primary' : 'text-ink-muted')} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{t(`decision.action.${kind}`)}</span>
                    <span className="block text-xs text-ink-muted">{t(`decision.actionHint.${kind}`)}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {selected !== null && (
            <div className="animate-rise-in space-y-4">
              <Field
                label={commentRequired ? t('decision.commentRequired') : t('decision.commentOptional')}
                hint={commentRequired ? t('decision.commentRequiredHint') : undefined}
                error={touched && commentMissing ? t('decision.commentMissing') : null}
              >
                {({ id, describedBy, invalid }) => (
                  <TextArea
                    id={id}
                    value={comment}
                    onChange={setComment}
                    rows={3}
                    maxLength={1000}
                    describedBy={describedBy}
                    invalid={invalid}
                    required={commentRequired}
                    placeholder={t('decision.commentPlaceholder')}
                  />
                )}
              </Field>
              {selected === 'reject_override' && (
                <div className="rounded-xl border border-line p-3">
                  <Switch checked={flagPriority} onChange={setFlagPriority} label={t('decision.flagPriority')} description={t('decision.flagPriorityHint')} />
                  {flagPriority && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                      <Flag aria-hidden="true" className="size-3.5" />
                      {t('decision.flagPriorityOn')}
                    </p>
                  )}
                </div>
              )}
              {incident.linkedRequestId !== null && (selected === 'dispatch_inspection' || selected === 'resolve') && (
                <p className="text-xs text-ink-muted">{t('decision.syncsRequest')}</p>
              )}
              {decide.error !== null && <InlineAlert tone="confirmed_fault">{t('decision.failed')}</InlineAlert>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button variant="ghost" onClick={reset} className="sm:flex-1">
                  {t('common.cancel')}
                </Button>
                <Button type="submit" variant={ACTION_META[selected].variant === 'secondary' ? 'primary' : ACTION_META[selected].variant} icon={ACTION_META[selected].icon} loading={decide.pending} className="sm:flex-[2]">
                  {t(`decision.confirm.${selected}`)}
                </Button>
              </div>
            </div>
          )}
        </form>
      )}
    </Card>
  );
}
