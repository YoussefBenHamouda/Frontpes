import { ArrowLeft, Bot, History, Lightbulb, MapPin, Network, UserRound } from 'lucide-react';
import type { Incident } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { HumanVerifiedBadge, IncidentStatusBadge, PriorityBadge, ProvenanceBadge, RequestStatusBadge } from '@/components/ui/Badges';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { InlineAlert, QueryBoundary } from '@/components/ui/Feedback';
import { ConfidenceGauge, SourceBadge } from './incidentUi';
import { DecisionBar } from './DecisionBar';
import { RequestReplyPanel } from './RequestReplyPanel';

function AiAssessmentCard({ incident }: { readonly incident: Incident }) {
  const { t, loc, fmt } = useT();
  const ai = incident.ai;
  return (
    <Card
      title={t('incident.aiAssessment')}
      icon={Bot}
      description={t('incident.aiAssessmentHint')}
      actions={<ProvenanceBadge provenance={ai.provenance} />}
    >
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
        <ConfidenceGauge value={ai.confidence} />
        <div className="space-y-2">
          <p className="text-sm leading-relaxed text-ink">{loc(ai.explanation)}</p>
          <p className="text-xs text-ink-subtle">
            {t('incident.modelMeta', { model: ai.modelVersion, time: fmt.dateTime(ai.assessedAt) })}
          </p>
        </div>
      </div>

      <h3 className="mb-3 mt-6 text-sm font-semibold text-ink">{t('incident.whyFlagged')}</h3>
      <ol className="space-y-3">
        {ai.topFactors.map((factor) => (
          <li key={factor.rank} className="flex gap-3">
            <span data-tone="ai_generated" className="tone-soft inline-flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
              {factor.rank}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink">{loc(factor.text)}</p>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1.5 flex-1 rounded-full bg-surface-sunken" aria-hidden="true">
                  <div data-tone="ai_generated" className="tone-solid h-full rounded-full" style={{ width: `${Math.round(factor.weight * 100).toString()}%` }} />
                </div>
                <span className="w-32 shrink-0 whitespace-nowrap text-right text-xs text-ink-muted">{t(`incident.influence.${factor.weight >= 0.7 ? 'strong' : factor.weight >= 0.4 ? 'moderate' : 'minor'}`)}</span>
              </div>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-6 border-l-2 border-primary pl-4">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <Lightbulb aria-hidden="true" className="size-4 text-ink-muted" />
          {t('incident.aiRecommendation')}
        </p>
        <p className="mt-1 text-sm text-ink">{loc(ai.recommendation)}</p>
        <p className="mt-2 text-xs text-ink-muted">{t('incident.proposedAction', { action: t(`proposedAction.${ai.proposedAction}`) })}</p>
      </div>
    </Card>
  );
}

function SimilarCases({ incident }: { readonly incident: Incident }) {
  const { t, loc, fmt } = useT();
  return (
    <Card title={t('incident.similarCases')} description={t('incident.similarCasesHint')} actions={<ProvenanceBadge provenance="ai_generated" />}>
      <ul className="grid grid-cols-1 divide-y divide-line-subtle md:grid-cols-3 md:divide-x md:divide-y-0">
        {incident.similarCases.map((item) => (
          <li key={item.id} className="py-3.5 first:pt-0 last:pb-0 md:px-4 md:py-0 md:first:pl-0 md:last:pr-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink-muted">{item.id}</span>
              <span data-tone="ai_generated" className="tone-badge">
                {t('incident.similarity', { value: fmt.percent(item.similarityPct, 0) })}
              </span>
            </div>
            <p className="mt-2 text-sm font-semibold text-ink">{loc(item.title)}</p>
            <p className="mt-0.5 text-xs text-ink-muted">
              {item.locationName} · {fmt.date(item.occurredAt)}
            </p>
            <p className="mt-2 text-sm text-ink">{loc(item.outcome)}</p>
            {item.resolutionMinutes !== null && (
              <p className="mt-1 text-xs text-ink-muted">
                {t('incident.resolvedIn', {
                  value: item.resolutionMinutes >= 120 ? t('unit.hours', { value: fmt.number(item.resolutionMinutes / 60, 1) }) : t('unit.minutes', { value: item.resolutionMinutes }),
                })}
              </p>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function DecisionHistory({ incident }: { readonly incident: Incident }) {
  const { t, fmt } = useT();
  const users = useDataQuery('demo-users', (s) => s.listDemoUsers());
  const nameOf = (id: string): string => users.data?.find((u) => u.id === id)?.fullName ?? id;
  return (
    <Card title={t('incident.history')} icon={History}>
      {incident.decisions.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('incident.noDecisionYet')}</p>
      ) : (
        <ol className="space-y-4">
          {incident.decisions
            .slice()
            .reverse()
            .map((decision) => (
              <li key={`${decision.kind}-${decision.decidedAt}`} className="border-l-2 border-primary pl-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-ink">{t(`decision.done.${decision.kind}`)}</span>
                  <HumanVerifiedBadge />
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {nameOf(decision.decidedBy)} · {fmt.dateTime(decision.decidedAt)}
                </p>
                {decision.comment !== null && <p className="mt-1.5 whitespace-pre-line break-words text-sm text-ink">{decision.comment}</p>}
                {decision.kind === 'reject_override' && decision.flagAiPriority && (
                  <p className="mt-1 text-xs font-medium text-warning-ink">{t('decision.priorityFlagged')}</p>
                )}
              </li>
            ))}
        </ol>
      )}
    </Card>
  );
}

export function IncidentDetailPage({ user, navigate, incidentId }: PageProps & { readonly incidentId: string }) {
  const { t, loc, fmt, place } = useT();
  const incident = useDataQuery(`incident:${incidentId}`, (s) => s.getIncident(incidentId));
  const requestId = incident.data?.linkedRequestId ?? null;
  const requests = useDataQuery('requests:all', (s) => s.listClientRequests({}), { enabled: requestId !== null });
  const request = requestId === null ? undefined : requests.data?.find((r) => r.id === requestId);

  return (
    <div className="space-y-5">
      <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => navigate('incidents')}>
        {t('incident.backToQueue')}
      </Button>
      <QueryBoundary query={incident} loadingLines={10}>
        {(data) => (
          <>
            <header className="pb-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <PriorityBadge priority={data.ai.priority} />
                <IncidentStatusBadge status={data.status} />
                <SourceBadge source={data.source} />
              </div>
              <h1 className="mt-3 text-xl font-semibold tracking-tight text-ink sm:text-2xl">{loc(data.ai.headline)}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
                <span>{data.id}</span>
                <span className="flex items-center gap-1">
                  <MapPin aria-hidden="true" className="size-4" />
                  {[data.location.nodeName, data.location.neighborhoodName, data.location.regionName]
                    .filter((part, index, all): part is string => part !== null && all.indexOf(part) === index)
                    .map(place)
                    .join(', ')}
                </span>
                <span>{t('incident.detectedAt', { time: fmt.dateTime(data.detectedAt) })}</span>
                {data.affectedHouseIds.length > 1 && <span>{t('incident.affectedHomes', { count: data.affectedHouseIds.length })}</span>}
              </div>
              <div className="mt-4">
                <Button size="sm" icon={Network} onClick={() => navigate('grid', data.affectedHouseIds[0] ?? data.nodeId)}>
                  {t('incident.viewOnGrid')}
                </Button>
              </div>
            </header>

            <InlineAlert tone="ai_anomaly" icon={Bot}>
              {t('incident.separationNote')}
            </InlineAlert>

            <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="min-w-0 space-y-8">
                <AiAssessmentCard incident={data} />
                <SimilarCases incident={data} />
              </div>
              <div className="space-y-8 lg:sticky lg:top-24 lg:self-start">
                <DecisionBar incident={data} actor={user.id} />
                {request !== undefined && (
                  <Card
                    title={t('incident.clientRequest')}
                    icon={UserRound}
                    actions={<RequestStatusBadge status={request.status} />}
                  >
                    <p className="text-sm font-semibold text-ink">{t(`requestCategory.${request.category}`)}</p>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {request.id} · {t('incident.clientUrgency', { value: t(`urgency.${request.reportedUrgency}`) })}
                    </p>
                    <p className="mt-2 whitespace-pre-line break-words border-l-2 border-line pl-3 text-sm text-ink">{request.description}</p>
                    <RequestReplyPanel request={request} actor={user.id} />
                  </Card>
                )}
                <DecisionHistory incident={data} />
              </div>
            </div>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}
