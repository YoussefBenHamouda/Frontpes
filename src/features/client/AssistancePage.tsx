import { useState, type FormEvent } from 'react';
import { MessageSquareText, Send, UserRound } from 'lucide-react';
import type { ClientRequest, NewClientRequestInput, ReportedUrgency, RequestCategory } from '@/types';
import { REPORTED_URGENCIES, REQUEST_CATEGORIES } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery, useMutation } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { selectPushToast, useToastStore } from '@/store/useToastStore';
import { RequestStatusBadge } from '@/components/ui/Badges';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader } from '@/components/ui/Card';
import { EmptyState, InlineAlert, QueryBoundary } from '@/components/ui/Feedback';
import { Field, Segmented, Select, TextArea } from '@/components/ui/Form';

const MIN_DESCRIPTION = 10;
const MAX_DESCRIPTION = 1000;

function RequestItem({ request }: { readonly request: ClientRequest }) {
  const { t, fmt } = useT();
  return (
    <li className="rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-ink">{t(`requestCategory.${request.category}`)}</p>
          <p className="text-xs text-ink-muted">
            {request.id} · {t('assistance.submittedAt', { date: fmt.dateTime(request.createdAt) })}
          </p>
        </div>
        <RequestStatusBadge status={request.status} />
      </div>
      <p className="mt-2 whitespace-pre-line break-words text-sm text-ink">{request.description}</p>
      <ol className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted" aria-label={t('assistance.progress')}>
        {(['submitted', 'dispatched', 'resolved'] as const).map((step) => {
          const order = { submitted: 0, dispatched: 1, resolved: 2 } as const;
          const reached = order[request.status] >= order[step];
          return (
            <li key={step} className={reached ? 'font-semibold text-ink' : ''} aria-current={request.status === step ? 'step' : undefined}>
              {reached ? '● ' : '○ '}
              {t(`requestStatus.${step}`)}
            </li>
          );
        })}
      </ol>
      {request.supervisorNote !== null && (
        <div className="mt-3 rounded-lg bg-primary-soft px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
            <UserRound aria-hidden="true" className="size-3.5" />
            {t('assistance.noteFromSteg', { date: fmt.dateTime(request.updatedAt) })}
          </p>
          <p className="mt-1 whitespace-pre-line break-words text-sm text-ink">{request.supervisorNote}</p>
        </div>
      )}
    </li>
  );
}

export function AssistancePage({ user }: PageProps) {
  const { t } = useT();
  const pushToast = useToastStore(selectPushToast);
  const [category, setCategory] = useState<RequestCategory>('power_outage');
  const [urgency, setUrgency] = useState<ReportedUrgency>('normal');
  const [description, setDescription] = useState('');
  const [touched, setTouched] = useState(false);
  const requests = useDataQuery(`requests:${user.id}`, (s) => s.listClientRequests({ clientUserId: user.id }));
  const submit = useMutation((service, input: NewClientRequestInput) => service.submitClientRequest(user.id, input));

  if (user.houseId === null) return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;

  const trimmed = description.trim();
  const descriptionError = touched && trimmed.length < MIN_DESCRIPTION ? t('assistance.descriptionTooShort', { min: MIN_DESCRIPTION }) : null;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTouched(true);
    if (trimmed.length < MIN_DESCRIPTION) return;
    const created = await submit.run({ category, reportedUrgency: urgency, description: trimmed });
    if (created !== undefined) {
      setDescription('');
      setTouched(false);
      setUrgency('normal');
      pushToast(t('assistance.submitted', { id: created.id }));
    }
  };

  return (
    <div>
      <PageHeader title={t('assistance.title')} description={t('assistance.description')} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-2" title={t('assistance.formTitle')} icon={MessageSquareText}>
          <form onSubmit={(event) => void onSubmit(event)} noValidate className="space-y-4">
            <Field label={t('assistance.category')}>
              {({ id }) => (
                <Select
                  id={id}
                  value={category}
                  onChange={setCategory}
                  options={REQUEST_CATEGORIES.map((value) => ({ value, label: t(`requestCategory.${value}`) }))}
                />
              )}
            </Field>
            <div>
              <p className="mb-1.5 text-sm font-medium text-ink">{t('assistance.urgency')}</p>
              <Segmented
                ariaLabel={t('assistance.urgency')}
                value={urgency}
                onChange={setUrgency}
                options={REPORTED_URGENCIES.map((value) => ({ value, label: t(`urgency.${value}`) }))}
              />
              <p className="mt-1.5 text-xs text-ink-muted">{t('assistance.urgencyHint')}</p>
            </div>
            <Field
              label={t('assistance.descriptionLabel')}
              hint={t('assistance.descriptionHint', { count: trimmed.length, max: MAX_DESCRIPTION })}
              error={descriptionError}
            >
              {({ id, describedBy, invalid }) => (
                <TextArea
                  id={id}
                  value={description}
                  onChange={setDescription}
                  placeholder={t('assistance.descriptionPlaceholder')}
                  maxLength={MAX_DESCRIPTION}
                  describedBy={describedBy}
                  invalid={invalid}
                  required
                />
              )}
            </Field>
            {category === 'safety_hazard' && (
              <InlineAlert tone="confirmed_fault">{t('assistance.safetyAdvice')}</InlineAlert>
            )}
            {submit.error !== null && <InlineAlert tone="confirmed_fault">{t('assistance.submitFailed')}</InlineAlert>}
            <Button type="submit" variant="primary" icon={Send} loading={submit.pending} className="w-full">
              {t('assistance.submit')}
            </Button>
          </form>
        </Card>

        <Card className="lg:col-span-3" title={t('assistance.myRequests')} description={t('assistance.liveHint')}>
          <QueryBoundary query={requests}>
            {(list) =>
              list.length === 0 ? (
                <EmptyState title={t('assistance.emptyTitle')} description={t('assistance.emptyBody')} />
              ) : (
                <ul className="space-y-3" aria-live="polite">
                  {list.map((request) => (
                    <RequestItem key={request.id} request={request} />
                  ))}
                </ul>
              )
            }
          </QueryBoundary>
        </Card>
      </div>
    </div>
  );
}
