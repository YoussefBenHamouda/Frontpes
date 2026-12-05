/**
 * Deterministic baseline for "Reset Demo Data".
 * Content is fixed; timestamps are anchored relative to the moment of reset so
 * the demo always looks current.
 */
import type {
  AnomalyType,
  AuditAction,
  AuditLogEntry,
  AuditTargetType,
  ClientRequest,
  DemoUserId,
  HouseId,
  ImportedDataset,
  Incident,
  IncidentId,
  IncidentLocation,
  IncidentPriority,
  IncidentSource,
  IncidentStatus,
  IsoDateTime,
  LocalizedText,
  NodeId,
  RequestId,
  ScenarioInstanceId,
  SupervisorDecision,
  TriggeredScenario,
} from '@/types';
import { buildAiAssessment, findSimilarCases } from './narratives';
import { COUNTRY_ID, findDemoUser, HOUSE_BY_ID, NEIGHBORHOOD_BY_ID, REGION_BY_ID, regionOf } from './topology';

export interface DemoSequences {
  readonly request: number;
  readonly incident: number;
  readonly audit: number;
  readonly dataset: number;
  readonly scenario: number;
}

/** Everything the mock "backend" persists. Node states are derived from incidents. */
export interface DemoDataState {
  readonly requests: readonly ClientRequest[];
  readonly incidents: readonly Incident[];
  readonly auditLogs: readonly AuditLogEntry[];
  readonly importedDatasets: readonly ImportedDataset[];
  readonly triggeredScenarios: readonly TriggeredScenario[];
  readonly sequences: DemoSequences;
  readonly createdAt: IsoDateTime;
}

const MINUTE_MS = 60_000;

export function iso(epochMs: number): IsoDateTime {
  return new Date(epochMs).toISOString();
}

export function locationOf(nodeId: NodeId): IncidentLocation {
  const house = HOUSE_BY_ID.get(nodeId);
  if (house !== undefined) {
    return {
      nodeName: house.id,
      neighborhoodName: NEIGHBORHOOD_BY_ID.get(house.neighborhoodId)?.name ?? null,
      regionName: REGION_BY_ID.get(house.regionId)?.name ?? '',
    };
  }
  const neighborhood = NEIGHBORHOOD_BY_ID.get(nodeId);
  if (neighborhood !== undefined) {
    return {
      nodeName: neighborhood.name,
      neighborhoodName: neighborhood.name,
      regionName: REGION_BY_ID.get(neighborhood.regionId)?.name ?? '',
    };
  }
  const region = REGION_BY_ID.get(nodeId);
  return { nodeName: region?.name ?? 'Tunisia', neighborhoodName: null, regionName: region?.name ?? 'Tunisia' };
}

export function placeLabel(nodeId: NodeId): string {
  const location = locationOf(nodeId);
  if (location.neighborhoodName !== null && location.neighborhoodName !== location.nodeName) {
    return `${location.nodeName}, ${location.neighborhoodName}`;
  }
  return location.nodeName;
}

export function formatIncidentId(sequence: number): IncidentId {
  return `INC-${sequence.toString()}`;
}

export function formatRequestId(sequence: number): RequestId {
  return `REQ-${sequence.toString()}`;
}

export function formatAuditId(sequence: number): string {
  return `AUD-${sequence.toString().padStart(5, '0')}`;
}

export function formatScenarioInstanceId(sequence: number): ScenarioInstanceId {
  return `SCN-${sequence.toString().padStart(3, '0')}`;
}

export function formatDatasetId(sequence: number): string {
  return `DS-${sequence.toString().padStart(3, '0')}`;
}

export interface NewIncidentParams {
  readonly id: IncidentId;
  readonly source: IncidentSource;
  readonly status: IncidentStatus;
  readonly nodeId: NodeId;
  readonly affectedHouseIds: readonly HouseId[];
  readonly anomalyType: AnomalyType;
  readonly priority: IncidentPriority;
  readonly detectedAtMs: number;
  readonly decisions: readonly SupervisorDecision[];
  readonly linkedRequestId: RequestId | null;
  readonly scenarioInstanceId: ScenarioInstanceId | null;
  readonly overrideThirdFactor?: LocalizedText;
}

export function makeIncident(params: NewIncidentParams): Incident {
  const region = regionOf(params.nodeId);
  const detectedAt = iso(params.detectedAtMs);
  const lastDecision = params.decisions[params.decisions.length - 1];
  const assessmentInput = {
    key: params.id,
    anomalyType: params.anomalyType,
    priority: params.priority,
    place: placeLabel(params.nodeId),
    assessedAt: iso(params.detectedAtMs + 2 * 1000),
  };
  return {
    id: params.id,
    source: params.source,
    status: params.status,
    nodeId: params.nodeId,
    affectedHouseIds: params.affectedHouseIds,
    regionId: region?.id ?? COUNTRY_ID,
    location: locationOf(params.nodeId),
    detectedAt,
    updatedAt: lastDecision?.decidedAt ?? detectedAt,
    ai: buildAiAssessment(
      params.overrideThirdFactor === undefined
        ? assessmentInput
        : { ...assessmentInput, overrideThirdFactor: params.overrideThirdFactor },
    ),
    similarCases: findSimilarCases(params.anomalyType, params.id, params.detectedAtMs),
    decisions: params.decisions,
    linkedRequestId: params.linkedRequestId,
    scenarioInstanceId: params.scenarioInstanceId,
  };
}

export function makeAuditEntry(
  sequence: number,
  timestampMs: number,
  actorId: DemoUserId,
  action: AuditAction,
  targetType: AuditTargetType,
  targetId: string | null,
  comment: string | null,
): AuditLogEntry {
  const actor = findDemoUser(actorId);
  return {
    id: formatAuditId(sequence),
    timestamp: iso(timestampMs),
    actorId,
    actorName: actor.fullName,
    actorRole: actor.role,
    action,
    targetType,
    targetId,
    comment,
  };
}

const SUPERVISOR: DemoUserId = 'user_supervisor_amine';
const CLIENT: DemoUserId = 'user_client_youssef';

export function createBaselineData(nowMs: number): DemoDataState {
  const ago = (minutes: number): number => nowMs - minutes * MINUTE_MS;

  const incidents: Incident[] = [
    makeIncident({
      id: 'INC-2041',
      source: 'ai_detection',
      status: 'awaiting_decision',
      nodeId: 'house_12',
      affectedHouseIds: ['house_12'],
      anomalyType: 'consumption_spike',
      priority: 'high',
      detectedAtMs: ago(38),
      decisions: [],
      linkedRequestId: null,
      scenarioInstanceId: null,
    }),
    makeIncident({
      id: 'INC-2042',
      source: 'ai_detection',
      status: 'awaiting_decision',
      nodeId: 'house_38',
      affectedHouseIds: ['house_38'],
      anomalyType: 'voltage_sag',
      priority: 'medium',
      detectedAtMs: ago(72),
      decisions: [],
      linkedRequestId: null,
      scenarioInstanceId: null,
    }),
    makeIncident({
      id: 'INC-2038',
      source: 'ai_detection',
      status: 'approved',
      nodeId: 'house_52',
      affectedHouseIds: ['house_52'],
      anomalyType: 'overload',
      priority: 'critical',
      detectedAtMs: ago(185),
      decisions: [
        {
          kind: 'approve',
          comment: 'Confirmed against feeder SCADA readings. Crew booked for first slot.',
          decidedBy: SUPERVISOR,
          decidedAt: iso(ago(164)),
          verification: 'human_verified',
        },
      ],
      linkedRequestId: null,
      scenarioInstanceId: null,
    }),
    makeIncident({
      id: 'INC-2035',
      source: 'ai_detection',
      status: 'dispatched',
      nodeId: 'house_27',
      affectedHouseIds: ['house_27'],
      anomalyType: 'meter_tamper_suspected',
      priority: 'high',
      detectedAtMs: ago(362),
      decisions: [
        {
          kind: 'dispatch_inspection',
          comment: 'Inspector Karim H. assigned, on site before 16:00.',
          decidedBy: SUPERVISOR,
          decidedAt: iso(ago(301)),
          verification: 'human_verified',
        },
      ],
      linkedRequestId: null,
      scenarioInstanceId: null,
    }),
    makeIncident({
      id: 'INC-2033',
      source: 'ai_detection',
      status: 'approved',
      nodeId: 'house_60',
      affectedHouseIds: ['house_60'],
      anomalyType: 'outage',
      priority: 'critical',
      detectedAtMs: ago(121),
      decisions: [
        {
          kind: 'approve',
          comment: null,
          decidedBy: SUPERVISOR,
          decidedAt: iso(ago(110)),
          verification: 'human_verified',
        },
      ],
      linkedRequestId: null,
      scenarioInstanceId: null,
    }),
    makeIncident({
      id: 'INC-2039',
      source: 'ai_detection',
      status: 'rejected',
      nodeId: 'house_20',
      affectedHouseIds: ['house_20'],
      anomalyType: 'communication_loss',
      priority: 'low',
      detectedAtMs: ago(540),
      decisions: [
        {
          kind: 'reject_override',
          comment: 'Meter was replaced yesterday; a reporting gap during commissioning is expected.',
          flagAiPriority: false,
          decidedBy: SUPERVISOR,
          decidedAt: iso(ago(498)),
          verification: 'human_verified',
        },
      ],
      linkedRequestId: null,
      scenarioInstanceId: null,
    }),
    makeIncident({
      id: 'INC-2030',
      source: 'client_request',
      status: 'resolved',
      nodeId: 'house_03',
      affectedHouseIds: ['house_03'],
      anomalyType: 'communication_loss',
      priority: 'low',
      detectedAtMs: ago(3 * 24 * 60 + 40),
      decisions: [
        {
          kind: 'dispatch_inspection',
          comment: 'Technician scheduled for tomorrow morning.',
          decidedBy: SUPERVISOR,
          decidedAt: iso(ago(3 * 24 * 60 - 25)),
          verification: 'human_verified',
        },
        {
          kind: 'resolve',
          comment: 'Meter communication module replaced. Readings are back to normal.',
          decidedBy: SUPERVISOR,
          decidedAt: iso(ago(2 * 24 * 60 + 15)),
          verification: 'human_verified',
        },
      ],
      linkedRequestId: 'REQ-1007',
      scenarioInstanceId: null,
    }),
  ];

  const requests: ClientRequest[] = [
    {
      id: 'REQ-1007',
      clientUserId: CLIENT,
      houseId: 'house_03',
      category: 'meter_issue',
      description: 'My meter display has been blank since yesterday evening.',
      reportedUrgency: 'normal',
      status: 'resolved',
      createdAt: iso(ago(3 * 24 * 60 + 41)),
      updatedAt: iso(ago(2 * 24 * 60 + 15)),
      supervisorNote: 'Meter communication module replaced. Readings are back to normal.',
      handledBy: SUPERVISOR,
      linkedIncidentId: 'INC-2030',
    },
  ];

  const auditSeed: readonly [number, DemoUserId, AuditLogEntry['action'], AuditTargetType, string, string | null][] = [
    [3 * 24 * 60 + 41, CLIENT, 'client_request_submitted', 'client_request', 'REQ-1007', null],
    [3 * 24 * 60 - 25, SUPERVISOR, 'client_request_dispatched', 'client_request', 'REQ-1007', 'Technician scheduled for tomorrow morning.'],
    [2 * 24 * 60 + 15, SUPERVISOR, 'client_request_resolved', 'client_request', 'REQ-1007', 'Meter communication module replaced. Readings are back to normal.'],
    [498, SUPERVISOR, 'incident_rejected', 'incident', 'INC-2039', 'Meter was replaced yesterday; a reporting gap during commissioning is expected.'],
    [301, SUPERVISOR, 'incident_dispatched', 'incident', 'INC-2035', 'Inspector Karim H. assigned, on site before 16:00.'],
    [164, SUPERVISOR, 'incident_approved', 'incident', 'INC-2038', 'Confirmed against feeder SCADA readings. Crew booked for first slot.'],
    [110, SUPERVISOR, 'incident_approved', 'incident', 'INC-2033', null],
  ];

  const auditLogs = auditSeed.map(([minutesAgo, actor, action, targetType, targetId, comment], index) =>
    makeAuditEntry(index + 1, ago(minutesAgo), actor, action, targetType, targetId, comment),
  );

  return {
    requests,
    incidents,
    auditLogs: auditLogs.reverse(),
    importedDatasets: [],
    triggeredScenarios: [],
    sequences: {
      request: 1008,
      incident: 2043,
      audit: auditSeed.length + 1,
      dataset: 1,
      scenario: 1,
    },
    createdAt: iso(nowMs),
  };
}
