import { effectiveProvenance } from '@/lib/provenance';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type {
  IncidentPriority,
  IncidentStatus,
  NodeState,
  Provenance,
  RegionalStatusLevel,
  RequestStatus,
  ServiceHealthStatus,
  UiTone,
} from '@/types';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import {
  HEALTH_SPEC,
  INCIDENT_STATUS_SPEC,
  NODE_STATE_SPEC,
  PRIORITY_SPEC,
  PROVENANCE_SPEC,
  REGIONAL_STATUS_SPEC,
  REQUEST_STATUS_SPEC,
} from './tones';

interface ToneBadgeProps {
  readonly tone: UiTone;
  readonly icon?: LucideIcon;
  readonly children: ReactNode;
  readonly className?: string;
  readonly title?: string;
}

export function ToneBadge({ tone, icon: Icon, children, className, title }: ToneBadgeProps) {
  return (
    <span data-tone={tone} className={cn('tone-badge', className)} title={title}>
      {Icon !== undefined && <Icon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2.25} />}
      <span className="truncate">{children}</span>
    </span>
  );
}

export function NodeStateBadge({ state, className }: { readonly state: NodeState; readonly className?: string }) {
  const { t } = useT();
  const spec = NODE_STATE_SPEC[state];
  return (
    <ToneBadge tone={spec.tone} icon={spec.icon} className={className}>
      {t(`nodeState.${state}`)}
    </ToneBadge>
  );
}

export function ProvenanceBadge({ provenance, className }: { readonly provenance: Provenance; readonly className?: string }) {
  const { t } = useT();
  const shown = effectiveProvenance(provenance);
  const spec = PROVENANCE_SPEC[shown];
  return (
    <ToneBadge tone={spec.tone} icon={spec.icon} className={className} title={t(`provenance.${shown}.hint`)}>
      {t(`provenance.${shown}`)}
    </ToneBadge>
  );
}

export function PriorityBadge({ priority, className }: { readonly priority: IncidentPriority; readonly className?: string }) {
  const { t } = useT();
  const spec = PRIORITY_SPEC[priority];
  return (
    <ToneBadge tone={spec.tone} icon={spec.icon} className={className} title={t('priority.aiAssignedHint')}>
      {t(`priority.${priority}`)}
    </ToneBadge>
  );
}

export function IncidentStatusBadge({ status, className }: { readonly status: IncidentStatus; readonly className?: string }) {
  const { t } = useT();
  const spec = INCIDENT_STATUS_SPEC[status];
  return (
    <ToneBadge tone={spec.tone} icon={spec.icon} className={className}>
      {t(`incidentStatus.${status}`)}
    </ToneBadge>
  );
}

export function RequestStatusBadge({ status, className }: { readonly status: RequestStatus; readonly className?: string }) {
  const { t } = useT();
  const spec = REQUEST_STATUS_SPEC[status];
  return (
    <ToneBadge tone={spec.tone} icon={spec.icon} className={className}>
      {t(`requestStatus.${status}`)}
    </ToneBadge>
  );
}

export function HealthBadge({ status, className }: { readonly status: ServiceHealthStatus; readonly className?: string }) {
  const { t } = useT();
  const spec = HEALTH_SPEC[status];
  return (
    <ToneBadge tone={spec.tone} icon={spec.icon} className={className}>
      {t(`health.${status}`)}
    </ToneBadge>
  );
}

export function RegionalStatusBadge({
  level,
  regionName,
  className,
}: {
  readonly level: RegionalStatusLevel;
  readonly regionName: string;
  readonly className?: string;
}) {
  const { t } = useT();
  const spec = REGIONAL_STATUS_SPEC[level];
  return (
    <ToneBadge tone={spec.tone} icon={spec.icon} className={className}>
      {t('client.regionStatusValue', { region: regionName, status: t(`regionalStatus.${level}`) })}
    </ToneBadge>
  );
}

/** "Verified by a person" marker used next to human decisions. */
export function HumanVerifiedBadge({ className }: { readonly className?: string }) {
  const { t } = useT();
  return (
    <ToneBadge tone="primary" icon={NODE_STATE_SPEC.normal.icon} className={className}>
      {t('verification.human_verified')}
    </ToneBadge>
  );
}
