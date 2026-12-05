/**
 * Maps domain enumerations to visual tones (CSS `data-tone`) and Lucide icons.
 * Colour is never the only cue: every tone is paired with an icon and a label.
 */
import {
  Ban,
  BadgeCheck,
  Bot,
  Calculator,
  Circle,
  CircleCheck,
  CircleSlash,
  CircleX,
  FlaskConical,
  Gauge,
  Hourglass,
  LoaderCircle,
  PowerOff,
  Send,
  SignalHigh,
  SignalLow,
  SignalMedium,
  Siren,
  Sparkles,
  Sun,
  TriangleAlert,
  Truck,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type {
  IncidentPriority,
  IncidentStatus,
  NodeState,
  PipelineStepStatus,
  Provenance,
  RegionalStatusLevel,
  RequestStatus,
  ServiceHealthStatus,
  UiTone,
} from '@/types';

export interface ToneSpec {
  readonly tone: UiTone;
  readonly icon: LucideIcon;
}

export const NODE_STATE_SPEC: Readonly<Record<NodeState, ToneSpec>> = {
  normal: { tone: 'normal', icon: CircleCheck },
  ai_anomaly: { tone: 'ai_anomaly', icon: Sparkles },
  confirmed_fault: { tone: 'confirmed_fault', icon: TriangleAlert },
  power_off: { tone: 'power_off', icon: PowerOff },
  under_investigation: { tone: 'under_investigation', icon: Wrench },
  prosumer_exporting: { tone: 'prosumer_exporting', icon: Sun },
};

export const PROVENANCE_SPEC: Readonly<Record<Provenance, ToneSpec>> = {
  measured: { tone: 'measured', icon: Gauge },
  estimated: { tone: 'estimated', icon: Calculator },
  simulated: { tone: 'simulated', icon: FlaskConical },
  ai_generated: { tone: 'ai_generated', icon: Bot },
};

export const PRIORITY_SPEC: Readonly<Record<IncidentPriority, ToneSpec>> = {
  low: { tone: 'neutral', icon: SignalLow },
  medium: { tone: 'under_investigation', icon: SignalMedium },
  high: { tone: 'ai_anomaly', icon: SignalHigh },
  critical: { tone: 'confirmed_fault', icon: Siren },
};

export const PRIORITY_RANK: Readonly<Record<IncidentPriority, number>> = { low: 0, medium: 1, high: 2, critical: 3 };

export const INCIDENT_STATUS_SPEC: Readonly<Record<IncidentStatus, ToneSpec>> = {
  awaiting_decision: { tone: 'ai_anomaly', icon: Hourglass },
  approved: { tone: 'confirmed_fault', icon: BadgeCheck },
  dispatched: { tone: 'under_investigation', icon: Truck },
  resolved: { tone: 'normal', icon: CircleCheck },
  rejected: { tone: 'neutral', icon: Ban },
};

export const REQUEST_STATUS_SPEC: Readonly<Record<RequestStatus, ToneSpec>> = {
  submitted: { tone: 'primary', icon: Send },
  dispatched: { tone: 'under_investigation', icon: Truck },
  resolved: { tone: 'normal', icon: CircleCheck },
};

export const HEALTH_SPEC: Readonly<Record<ServiceHealthStatus, ToneSpec>> = {
  operational: { tone: 'normal', icon: CircleCheck },
  degraded: { tone: 'ai_anomaly', icon: TriangleAlert },
  down: { tone: 'confirmed_fault', icon: CircleX },
};

export const REGIONAL_STATUS_SPEC: Readonly<Record<RegionalStatusLevel, ToneSpec>> = {
  normal: { tone: 'normal', icon: CircleCheck },
  disturbed: { tone: 'ai_anomaly', icon: TriangleAlert },
  outage: { tone: 'power_off', icon: PowerOff },
};

export const PIPELINE_STATUS_SPEC: Readonly<Record<PipelineStepStatus, ToneSpec>> = {
  pending: { tone: 'neutral', icon: Circle },
  running: { tone: 'under_investigation', icon: LoaderCircle },
  succeeded: { tone: 'normal', icon: CircleCheck },
  failed: { tone: 'confirmed_fault', icon: CircleX },
  skipped: { tone: 'neutral', icon: CircleSlash },
};
