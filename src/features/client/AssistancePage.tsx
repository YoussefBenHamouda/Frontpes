/**
 * Client technical assistance: a request history (master) beside either the
 * "report a problem" form or the selected request's chronological timeline.
 * The timeline shows only what actually happened: the request's real status,
 * its creation and last-update times, and the note STEG wrote.
 */
import { useState, type FormEvent } from 'react';
import {
  Activity,
  CircleCheck,
  CircleDashed,
  Gauge,
  CircleHelp,
  Plus,
  PowerOff,
  Send,
  Sun,
  TriangleAlert,
  Truck,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import type { ClientRequest, NewClientRequestInput, ReportedUrgency, RequestCategory, RequestStatus } from '@/types';
import { REPORTED_URGENCIES, REQUEST_CATEGORIES } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery, useMutation } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { selectPushToast, useToastStore } from '@/store/useToastStore';
import { RequestStatusBadge } from '@/components/ui/Badges';
import { REQUEST_STATUS_SPEC } from '@/components/ui/tones';
import { Button } from '@/components/ui/Button';
import { EmptyState, InlineAlert, QueryBoundary } from '@/components/ui/Feedback';
import { Field, Segmented, TextArea } from '@/components/ui/Form';

const MIN_DESCRIPTION = 10;
const MAX_DESCRIPTION = 1000;

/**
 * The page remounts when the route param changes, so the "just sent" confirmation
 * is kept here for the session (UI only, never persisted).
 */
let lastSentId: string | null = null;

const CATEGORY_ICON: Readonly<Record<RequestCategory, LucideIcon>> = {
  power_outage: PowerOff,
  voltage_fluctuation: Activity,
  meter_issue: Gauge,
  solar_export_issue: Sun,
  safety_hazard: TriangleAlert,
  other: CircleHelp,
};

/* ------------------------------------------------------------------ */
/* Request list                                                         */
/* ------------------------------------------------------------------ */

function RequestRow({ request, selected, onSelect }: { readonly request: ClientRequest; readonly selected: boolean; readonly onSelect: () => void }) {
  const { t, fmt } = useT();
  const Icon = CATEGORY_ICON[request.category];
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'request-row group flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left focus-ring',
          selected && 'is-selected',
        )}
      >
        <span className="request-glyph mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg">
          <Icon aria-hidden="true" className="size-4" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-2">
            <span className="truncate text-sm font-semibold text-ink">{t(`requestCategory.${request.category}`)}</span>
            {request.supervisorNote !== null && (
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-label={t('assistance.hasNote')} />
            )}
          </span>
          <span className="mt-0.5 block truncate text-[0.8125rem] text-ink-muted">{request.description}</span>
          <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <RequestStatusBadge status={request.status} />
            <span className="numeric text-xs text-ink-subtle">
              {request.id} · {fmt.dayMonth(request.createdAt)}
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Timeline                                                             */
/* ------------------------------------------------------------------ */

interface TimelineEvent {
  readonly key: string;
  readonly kind: 'done' | 'next';
  readonly icon: LucideIcon;
  readonly tone: string;
  readonly title: string;
  readonly at: string | null;
  readonly body: string | null;
  readonly note: string | null;
}

function eventsOf(request: ClientRequest, t: ReturnType<typeof useT>['t']): TimelineEvent[] {
  const events: TimelineEvent[] = [
    {
      key: 'submitted',
      kind: 'done',
      icon: Send,
      tone: REQUEST_STATUS_SPEC.submitted.tone,
      title: t('assistance.event.submitted'),
      at: request.createdAt,
      body: t('assistance.event.submittedBody', { urgency: t(`urgency.${request.reportedUrgency}`) }),
      note: null,
    },
  ];
  const step = (status: Exclude<RequestStatus, 'submitted'>, icon: LucideIcon): TimelineEvent => ({
    key: status,
    kind: 'done',
    icon,
    tone: REQUEST_STATUS_SPEC[status].tone,
    title: t(`assistance.event.${status}`),
    at: request.updatedAt,
    body: null,
    note: request.supervisorNote,
  });
  if (request.status === 'submitted') {
    if (request.supervisorNote !== null) {
      events.push({ key: 'note', kind: 'done', icon: UserRound, tone: 'primary', title: t('assistance.event.note'), at: request.updatedAt, body: null, note: request.supervisorNote });
    }
    events.push({ key: 'review', kind: 'next', icon: CircleDashed, tone: 'neutral', title: t('assistance.event.pendingReview'), at: null, body: t('assistance.event.pendingReviewBody'), note: null });
  } else if (request.status === 'dispatched') {
    events.push(step('dispatched', Truck));
    events.push({ key: 'resolution', kind: 'next', icon: CircleDashed, tone: 'neutral', title: t('assistance.event.pendingResolution'), at: null, body: t('assistance.event.pendingResolutionBody'), note: null });
  } else {
    events.push(step('resolved', CircleCheck));
  }
  return events;
}

function RequestTimeline({ request }: { readonly request: ClientRequest }) {
  const { t, fmt } = useT();
  const events = eventsOf(request, t);
  return (
    <ol className="request-timeline" aria-label={t('assistance.progress')}>
      {events.map((event, index) => {
        const Icon = event.icon;
        const current = event.kind === 'done' && (index === events.length - 1 || events[index + 1]?.kind === 'next');
        return (
          <li key={event.key} className={cn('request-event', event.kind === 'next' && 'is-next')} aria-current={current ? 'step' : undefined}>
            <span data-tone={event.tone} className={cn('request-node', event.kind === 'done' ? 'tone-soft tone-border' : '')} aria-hidden="true">
              <Icon className="size-4" strokeWidth={2} />
            </span>
            <div className="min-w-0 pb-6">
              <p className={cn('text-sm font-semibold', event.kind === 'next' ? 'text-ink-muted' : 'text-ink')}>
                {event.kind === 'next' && <span className="sr-only">{t('assistance.nextStep')}: </span>}
                {event.title}
              </p>
              {event.at !== null && <p className="numeric mt-0.5 text-xs text-ink-subtle">{fmt.dateTime(event.at)}</p>}
              {event.body !== null && <p className="mt-1.5 text-[0.8125rem] text-ink-muted">{event.body}</p>}
              {event.note !== null && (
                <figure className="request-note mt-3 rounded-xl px-4 py-3">
                  <figcaption className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                    <UserRound aria-hidden="true" className="size-3.5" />
                    {t('assistance.noteFromStegShort')}
                  </figcaption>
                  <blockquote className="mt-1.5 whitespace-pre-line break-words text-sm leading-relaxed text-ink">{event.note}</blockquote>
                </figure>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function RequestDetail({ request, justSent }: { readonly request: ClientRequest; readonly justSent: boolean }) {
  const { t, fmt } = useT();
  const Icon = CATEGORY_ICON[request.category];
  return (
    <article className="card overflow-hidden" aria-labelledby="request-detail-title">
      <header className="hairline border-b px-5 py-5 sm:px-6">
        {justSent && (
          <InlineAlert tone="normal" icon={CircleCheck} className="mb-4">
            <p className="font-semibold">{t('assistance.sentTitle')}</p>
            <p className="mt-0.5">{t('assistance.sentBody', { id: request.id })}</p>
          </InlineAlert>
        )}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="request-glyph grid size-11 shrink-0 place-items-center rounded-xl">
              <Icon aria-hidden="true" className="size-5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <p className="numeric text-eyebrow uppercase text-ink-subtle">{t('assistance.reference', { id: request.id })}</p>
              <h2 id="request-detail-title" className="mt-0.5 text-lg font-semibold tracking-[-0.015em] text-ink">
                {t(`requestCategory.${request.category}`)}
              </h2>
            </div>
          </div>
          <RequestStatusBadge status={request.status} />
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-ink-subtle">{t('assistance.sentOn')}</dt>
            <dd className="numeric mt-0.5 font-medium text-ink">{fmt.date(request.createdAt)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-subtle">{t('assistance.lastUpdate')}</dt>
            <dd className="numeric mt-0.5 font-medium text-ink">{fmt.dateTime(request.updatedAt)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-subtle">{t('assistance.yourUrgency')}</dt>
            <dd className="mt-0.5 font-medium text-ink">{t(`urgency.${request.reportedUrgency}`)}</dd>
          </div>
        </dl>
      </header>
      <div className="px-5 py-5 sm:px-6">
        <h3 className="text-eyebrow uppercase text-ink-subtle">{t('assistance.yourDescription')}</h3>
        <p className="mt-2 whitespace-pre-line break-words border-l-2 border-line pl-3 text-sm leading-relaxed text-ink">{request.description}</p>
        <h3 className="mt-6 mb-4 text-eyebrow uppercase text-ink-subtle">{t('assistance.progress')}</h3>
        <RequestTimeline request={request} />
        <p className="text-xs text-ink-subtle">{t('assistance.liveHint')}</p>
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* New request form                                                     */
/* ------------------------------------------------------------------ */

function NewRequestForm({ userId, onCreated }: { readonly userId: PageProps['user']['id']; readonly onCreated: (request: ClientRequest) => void }) {
  const { t } = useT();
  const pushToast = useToastStore(selectPushToast);
  const [category, setCategory] = useState<RequestCategory>('power_outage');
  const [urgency, setUrgency] = useState<ReportedUrgency>('normal');
  const [description, setDescription] = useState('');
  const [touched, setTouched] = useState(false);
  const submit = useMutation((service, input: NewClientRequestInput) => service.submitClientRequest(userId, input));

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
      onCreated(created);
    }
  };

  return (
    <section className="card" aria-labelledby="new-request-title">
      <header className="hairline border-b px-5 py-5 sm:px-6">
        <p className="text-eyebrow uppercase text-ink-subtle">{t('assistance.newEyebrow')}</p>
        <h2 id="new-request-title" className="mt-0.5 text-lg font-semibold tracking-[-0.015em] text-ink">
          {t('assistance.formTitle')}
        </h2>
        <p className="mt-1 text-sm text-ink-muted">{t('assistance.formLead')}</p>
      </header>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="space-y-6 px-5 py-5 sm:px-6">
        <fieldset>
          <legend className="mb-2.5 text-sm font-medium text-ink">
            {t('assistance.category')}
          </legend>
          <div role="radiogroup" aria-label={t('assistance.category')} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {REQUEST_CATEGORIES.map((value) => {
              const Icon = CATEGORY_ICON[value];
              const checked = category === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onClick={() => setCategory(value)}
                  className={cn('category-tile flex min-h-14 items-center gap-3 rounded-xl px-3 py-2.5 text-left focus-ring', checked && 'is-checked')}
                >
                  <span aria-hidden="true" className="category-icon">
                    <Icon className="size-4" strokeWidth={1.9} />
                  </span>
                  <span className="text-[0.8125rem] font-medium leading-snug">{t(`requestCategory.${value}`)}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
        {category === 'safety_hazard' && <InlineAlert tone="confirmed_fault" icon={TriangleAlert}>{t('assistance.safetyAdvice')}</InlineAlert>}
        <div>
          <p className="mb-2.5 text-sm font-medium text-ink">
            {t('assistance.urgency')}
          </p>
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
              rows={5}
              required
            />
          )}
        </Field>
        {submit.error !== null && <InlineAlert tone="confirmed_fault">{t('assistance.submitFailed')}</InlineAlert>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
          <p className="text-xs text-ink-muted">{t('assistance.afterSubmit')}</p>
          <Button type="submit" variant="primary" icon={Send} loading={submit.pending}>
            {t('assistance.submit')}
          </Button>
        </div>
      </form>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export function AssistancePage({ user, navigate, requestParam }: PageProps & { readonly requestParam: string | null }) {
  const { t } = useT();
  const requests = useDataQuery(`requests:${user.id}`, (s) => s.listClientRequests({ clientUserId: user.id }));

  if (user.houseId === null) return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;

  return (
    <div>
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-eyebrow uppercase text-ink-subtle">{t('assistance.eyebrow')}</p>
          <h1 className="mt-1.5 text-[1.75rem] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-display">{t('assistance.title')}</h1>
          <p className="mt-2 max-w-2xl text-[0.9375rem] text-ink-muted">{t('assistance.description')}</p>
        </div>
        {requestParam !== null && (
          <Button variant="primary" icon={Plus} onClick={() => navigate('assistance', null)}>
            {t('assistance.formTitle')}
          </Button>
        )}
      </header>

      <QueryBoundary query={requests}>
        {(list) => {
          const selected = requestParam === null ? null : (list.find((request) => request.id === requestParam) ?? null);
          const open = list.filter((request) => request.status !== 'resolved').length;
          return (
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
              <section className="card order-2 lg:order-1 lg:sticky lg:top-24" aria-labelledby="my-requests-title">
                <header className="hairline flex items-center justify-between gap-2 border-b px-4 py-3.5">
                  <h2 id="my-requests-title" className="text-[0.9375rem] font-semibold text-ink">{t('assistance.myRequests')}</h2>
                  <span className="numeric text-xs text-ink-subtle">{t('assistance.openCount', { open, total: list.length })}</span>
                </header>
                {list.length === 0 ? (
                  <div className="p-4">
                    <EmptyState title={t('assistance.emptyTitle')} description={t('assistance.emptyBody')} />
                  </div>
                ) : (
                  <ul className="max-h-[36rem] space-y-1 overflow-y-auto p-2" aria-live="polite">
                    {list.map((request) => (
                      <RequestRow
                        key={request.id}
                        request={request}
                        selected={selected?.id === request.id}
                        onSelect={() => {
                          lastSentId = null;
                          navigate('assistance', request.id);
                        }}
                      />
                    ))}
                  </ul>
                )}
              </section>
              <div className="order-1 min-w-0 lg:order-2">
                {selected !== null ? (
                  <RequestDetail request={selected} justSent={lastSentId === selected.id} />
                ) : (
                  <>
                    {requestParam !== null && (
                      <InlineAlert tone="ai_anomaly" className="mb-4">{t('assistance.notFound')}</InlineAlert>
                    )}
                    <NewRequestForm
                      userId={user.id}
                      onCreated={(created) => {
                        lastSentId = created.id;
                        navigate('assistance', created.id);
                      }}
                    />
                  </>
                )}
              </div>
            </div>
          );
        }}
      </QueryBoundary>
    </div>
  );
}
