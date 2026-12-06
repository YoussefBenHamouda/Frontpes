import { useMemo, useState } from 'react';
import { ChevronRight, ClipboardList, Search } from 'lucide-react';
import type { ClientRequest, Incident, IncidentPriority, IncidentSource } from '@/types';
import { INCIDENT_PRIORITIES, INCIDENT_SOURCES } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { IncidentStatusBadge, PriorityBadge, RequestStatusBadge } from '@/components/ui/Badges';
import { Card, PageHeader } from '@/components/ui/Card';
import { EmptyState, InlineAlert, QueryBoundary } from '@/components/ui/Feedback';
import { Segmented, Select, TextInput } from '@/components/ui/Form';
import { PRIORITY_RANK, PRIORITY_SPEC } from '@/components/ui/tones';
import { ACTIVE_INCIDENT_STATUSES, CLOSED_INCIDENT_STATUSES, SourceBadge } from './incidentUi';

type StatusFilter = 'active' | 'awaiting' | 'closed' | 'all';
type SourceFilter = IncidentSource | 'any';

function matchesStatus(incident: Incident, filter: StatusFilter): boolean {
  switch (filter) {
    case 'active':
      return ACTIVE_INCIDENT_STATUSES.includes(incident.status);
    case 'awaiting':
      return incident.status === 'awaiting_decision';
    case 'closed':
      return CLOSED_INCIDENT_STATUSES.includes(incident.status);
    case 'all':
      return true;
  }
}

function IncidentRow({ incident, request, onOpen }: { readonly incident: Incident; readonly request: ClientRequest | undefined; readonly onOpen: () => void }) {
  const { t, loc, fmt, place } = useT();
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 px-4 py-4 text-left transition-colors hover:bg-surface-muted focus-ring sm:px-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <PriorityBadge priority={incident.ai.priority} />
            <IncidentStatusBadge status={incident.status} />
            <SourceBadge source={incident.source} />
            {request !== undefined && <RequestStatusBadge status={request.status} />}
          </div>
          <p className="mt-2 font-semibold text-ink">{loc(incident.ai.headline)}</p>
          <p className="mt-0.5 text-sm text-ink-muted">
            {incident.id} · {[incident.location.nodeName, incident.location.neighborhoodName, incident.location.regionName]
              .filter((part, index, all): part is string => part !== null && all.indexOf(part) === index)
              .map(place)
              .join(', ')}{' '}
            · {fmt.relative(incident.detectedAt, Date.now())}
          </p>
          {request !== undefined && (
            <p className="mt-1.5 line-clamp-1 text-sm text-ink">
              <span className="font-medium">{t(`requestCategory.${request.category}`)}:</span> {request.description}
            </p>
          )}
        </div>
        <div className="hidden shrink-0 text-right sm:block">
          <p className="text-xs text-ink-muted">{t('incident.aiConfidence')}</p>
          <p className="font-semibold numeric text-ink">{fmt.percent(incident.ai.confidence * 100, 0)}</p>
        </div>
        <ChevronRight aria-hidden="true" className="mt-1 size-5 shrink-0 text-ink-subtle" />
      </button>
    </li>
  );
}

export function IncidentsPage({ navigate }: PageProps) {
  const { t } = useT();
  const [status, setStatus] = useState<StatusFilter>('active');
  const [priorities, setPriorities] = useState<ReadonlySet<IncidentPriority>>(new Set());
  const [source, setSource] = useState<SourceFilter>('any');
  const [query, setQuery] = useState('');
  const incidents = useDataQuery('incidents:all', (s) => s.listIncidents({}));
  const requests = useDataQuery('requests:all', (s) => s.listClientRequests({}));
  const requestById = useMemo(() => new Map((requests.data ?? []).map((r) => [r.id, r])), [requests.data]);

  const counts = useMemo(() => {
    const list = incidents.data ?? [];
    return {
      awaiting: list.filter((i) => i.status === 'awaiting_decision').length,
      active: list.filter((i) => ACTIVE_INCIDENT_STATUSES.includes(i.status)).length,
      critical: list.filter((i) => ACTIVE_INCIDENT_STATUSES.includes(i.status) && i.ai.priority === 'critical').length,
      requests: (requests.data ?? []).filter((r) => r.status !== 'resolved').length,
    };
  }, [incidents.data, requests.data]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (incidents.data ?? [])
      .filter((incident) => matchesStatus(incident, status))
      .filter((incident) => priorities.size === 0 || priorities.has(incident.ai.priority))
      .filter((incident) => source === 'any' || incident.source === source)
      .filter((incident) => {
        if (needle === '') return true;
        const request = incident.linkedRequestId === null ? undefined : requestById.get(incident.linkedRequestId);
        return [
          incident.id,
          incident.location.nodeName,
          incident.location.neighborhoodName ?? '',
          incident.location.regionName,
          incident.ai.headline.en,
          incident.ai.headline.fr,
          request?.description ?? '',
        ]
          .join(' ')
          .toLowerCase()
          .includes(needle);
      })
      .slice()
      .sort((a, b) => {
        const activeA = ACTIVE_INCIDENT_STATUSES.includes(a.status) ? 1 : 0;
        const activeB = ACTIVE_INCIDENT_STATUSES.includes(b.status) ? 1 : 0;
        const awaitingA = a.status === 'awaiting_decision' ? 1 : 0;
        const awaitingB = b.status === 'awaiting_decision' ? 1 : 0;
        return (
          activeB - activeA ||
          awaitingB - awaitingA ||
          PRIORITY_RANK[b.ai.priority] - PRIORITY_RANK[a.ai.priority] ||
          b.detectedAt.localeCompare(a.detectedAt)
        );
      });
  }, [incidents.data, status, priorities, source, query, requestById]);

  const togglePriority = (priority: IncidentPriority) =>
    setPriorities((current) => {
      const next = new Set(current);
      if (next.has(priority)) next.delete(priority);
      else next.add(priority);
      return next;
    });

  return (
    <div className="space-y-5">
      <PageHeader title={t('incidents.title')} description={t('incidents.description')} />

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
        {(
          [
            ['incidents.countAwaiting', counts.awaiting, 'ai_anomaly'],
            ['incidents.countActive', counts.active, 'primary'],
            ['incidents.countCritical', counts.critical, 'confirmed_fault'],
            ['incidents.countOpenRequests', counts.requests, 'under_investigation'],
          ] as const
        ).map(([key, value, tone]) => (
          <div key={key} className="flex flex-col gap-1 bg-surface px-5 py-4">
            <dt className="text-sm text-ink-muted">{t(key)}</dt>
            <dd data-tone={tone} className="tone-text text-[1.75rem] font-semibold leading-none numeric">
              {value}
            </dd>
          </div>
        ))}
      </dl>

      <Card bodyClassName="p-0">
        <div className="flex flex-col gap-3 border-b border-line-subtle p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <Segmented
              ariaLabel={t('incidents.statusFilter')}
              value={status}
              onChange={setStatus}
              options={(['active', 'awaiting', 'closed', 'all'] as const).map((value) => ({ value, label: t(`incidents.filter.${value}`) }))}
            />
            <div className="relative lg:w-72">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
              <TextInput value={query} onChange={setQuery} type="search" ariaLabel={t('incidents.search')} placeholder={t('incidents.search')} className="pl-9" />
            </div>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div role="group" aria-label={t('incidents.priorityFilter')} className="flex flex-wrap gap-1.5">
              {INCIDENT_PRIORITIES.map((priority) => {
                const on = priorities.has(priority);
                const Icon = PRIORITY_SPEC[priority].icon;
                return (
                  <button
                    key={priority}
                    type="button"
                    aria-pressed={on}
                    onClick={() => togglePriority(priority)}
                    data-tone={PRIORITY_SPEC[priority].tone}
                    className={cn(
                      'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors focus-ring max-md:min-h-11',
                      on ? 'tone-soft tone-border' : 'border-line text-ink-muted hover:text-ink',
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4" />
                    {t(`priority.${priority}`)}
                  </button>
                );
              })}
            </div>
            <Select
              id="incident-source-filter"
              ariaLabel={t('incidents.sourceFilter')}
              value={source}
              onChange={setSource}
              className="sm:w-56"
              options={[
                { value: 'any' as const, label: t('incidents.anySource') },
                ...INCIDENT_SOURCES.map((value) => ({ value, label: t(`incidentSource.${value}`) })),
              ]}
            />
          </div>
          <InlineAlert tone="estimated">{t('incidents.priorityNote')}</InlineAlert>
        </div>
        <QueryBoundary query={incidents} loadingLines={6}>
          {() =>
            filtered.length === 0 ? (
              <EmptyState icon={ClipboardList} title={t('incidents.emptyTitle')} description={t('incidents.emptyBody')} />
            ) : (
              <ul className="divide-y divide-line-subtle" aria-label={t('incidents.listAria', { count: filtered.length })}>
                {filtered.map((incident) => (
                  <IncidentRow
                    key={incident.id}
                    incident={incident}
                    request={incident.linkedRequestId === null ? undefined : requestById.get(incident.linkedRequestId)}
                    onOpen={() => navigate('incidents', incident.id)}
                  />
                ))}
              </ul>
            )
          }
        </QueryBoundary>
      </Card>
    </div>
  );
}
