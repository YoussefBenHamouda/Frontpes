/**
 * Single definition of "active" for incidents, and the node state an incident imposes.
 * Every count in the app (map HUD, hover cards, list view, incidents queue, capacity header)
 * derives from the persisted incidents through these helpers; nothing else may redefine them.
 */
import type { Incident, IncidentStatus, NodeState } from '@/types';

/** Statuses that still need work: awaiting a decision, approved, or dispatched. */
export const ACTIVE_INCIDENT_STATUSES: readonly IncidentStatus[] = ['awaiting_decision', 'approved', 'dispatched'];
/** Statuses that are finished: resolved or rejected. */
export const CLOSED_INCIDENT_STATUSES: readonly IncidentStatus[] = ['resolved', 'rejected'];

export function isActiveIncidentStatus(status: IncidentStatus): boolean {
  return ACTIVE_INCIDENT_STATUSES.includes(status);
}

export function isActiveIncident(incident: Pick<Incident, 'status'>): boolean {
  return isActiveIncidentStatus(incident.status);
}

export function countActiveIncidents(incidents: readonly Pick<Incident, 'status'>[]): number {
  return incidents.filter(isActiveIncident).length;
}

/** Node state an incident imposes on the houses it affects (null = none). */
export function incidentNodeState(incident: Incident): NodeState | null {
  const outageMeasured = incident.ai.anomalyType === 'outage' && incident.source !== 'client_request';
  switch (incident.status) {
    case 'awaiting_decision':
      return outageMeasured ? 'power_off' : 'ai_anomaly';
    case 'approved':
      return outageMeasured ? 'power_off' : 'confirmed_fault';
    case 'dispatched':
      return 'under_investigation';
    case 'resolved':
    case 'rejected':
      return null;
  }
}
