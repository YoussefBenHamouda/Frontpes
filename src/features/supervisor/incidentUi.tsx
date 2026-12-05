import { Bot, FlaskConical, UserRound, type LucideIcon } from 'lucide-react';
import type { IncidentSource, IncidentStatus } from '@/types';
import { useT } from '@/i18n/useT';
import { ToneBadge } from '@/components/ui/Badges';

export const SOURCE_ICON: Readonly<Record<IncidentSource, LucideIcon>> = {
  ai_detection: Bot,
  client_request: UserRound,
  simulated_scenario: FlaskConical,
};

export function SourceBadge({ source }: { readonly source: IncidentSource }) {
  const { t } = useT();
  return (
    <ToneBadge tone={source === 'simulated_scenario' ? 'simulated' : source === 'client_request' ? 'primary' : 'ai_generated'} icon={SOURCE_ICON[source]}>
      {t(`incidentSource.${source}`)}
    </ToneBadge>
  );
}

export const ACTIVE_INCIDENT_STATUSES: readonly IncidentStatus[] = ['awaiting_decision', 'approved', 'dispatched'];
export const CLOSED_INCIDENT_STATUSES: readonly IncidentStatus[] = ['resolved', 'rejected'];

/** Semicircular confidence gauge (0–1). Value is also printed as text. */
export function ConfidenceGauge({ value }: { readonly value: number }) {
  const { t, fmt } = useT();
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  const band = pct >= 85 ? 'high' : pct >= 70 ? 'medium' : 'low';
  return (
    <div className="flex flex-col items-center" role="img" aria-label={t('incident.confidenceAria', { value: fmt.percent(pct, 0) })}>
      <svg viewBox="0 0 120 70" className="w-36" aria-hidden="true">
        <path d="M 10 62 A 50 50 0 0 1 110 62" fill="none" className="stroke-surface-sunken" strokeWidth={11} strokeLinecap="round" />
        <path
          d="M 10 62 A 50 50 0 0 1 110 62"
          fill="none"
          data-tone="ai_generated"
          className="tone-arc"
          strokeWidth={11}
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${pct.toString()} 100`}
        />
      </svg>
      <p className="-mt-8 text-2xl font-semibold tabular-nums text-ink">{fmt.percent(pct, 0)}</p>
      <p className="mt-0.5 text-xs font-medium text-ink-muted">{t(`incident.confidenceBand.${band}`)}</p>
    </div>
  );
}
