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
  HouseLoadClass,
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
import { COUNTRY_ID, findDemoUser, HOUSE_BY_ID, housesUnder, NEIGHBORHOOD_BY_ID, REGION_BY_ID, regionOf } from './topology';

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

/** The n-th house of a contract class in a neighbourhood (deterministic; throws if the seed changed). */
function houseIn(neighborhoodId: NodeId, loadClass: HouseLoadClass, nth = 0): HouseId {
  const house = housesUnder(neighborhoodId).filter((h) => h.loadClass === loadClass)[nth];
  if (house === undefined) throw new Error(`No ${loadClass} house #${nth.toString()} in ${neighborhoodId}`);
  return house.id;
}

type DecisionAt = (minutesAgo: number) => number;

function approve(at: DecisionAt, minutesAgo: number, comment: string | null): SupervisorDecision {
  return { kind: 'approve', comment, decidedBy: SUPERVISOR, decidedAt: iso(at(minutesAgo)), verification: 'human_verified' };
}

function dispatch(at: DecisionAt, minutesAgo: number, comment: string | null): SupervisorDecision {
  return { kind: 'dispatch_inspection', comment, decidedBy: SUPERVISOR, decidedAt: iso(at(minutesAgo)), verification: 'human_verified' };
}

function resolve(at: DecisionAt, minutesAgo: number, comment: string | null): SupervisorDecision {
  return { kind: 'resolve', comment, decidedBy: SUPERVISOR, decidedAt: iso(at(minutesAgo)), verification: 'human_verified' };
}

function reject(at: DecisionAt, minutesAgo: number, comment: string): SupervisorDecision {
  return { kind: 'reject_override', comment, flagAiPriority: false, decidedBy: SUPERVISOR, decidedAt: iso(at(minutesAgo)), verification: 'human_verified' };
}

const DECISION_AUDIT_ACTION: Readonly<Record<SupervisorDecision['kind'], AuditAction>> = {
  approve: 'incident_approved',
  dispatch_inspection: 'incident_dispatched',
  reject_override: 'incident_rejected',
  resolve: 'incident_resolved',
};

const HOUR_MIN = 60;
const DAY_MIN = 24 * 60;

/**
 * Incident queue across the other governorates: AI detections at every stage
 * (awaiting, approved, dispatched, resolved, rejected), chosen to match each
 * region's profile (overloads on urban and industrial high-load contracts,
 * reverse flow at southern prosumers, storm outages in the north-west).
 */
function regionalIncidents(ago: DecisionAt): Incident[] {
  const ai = (
    id: IncidentId,
    status: IncidentStatus,
    nodeId: NodeId,
    affectedHouseIds: readonly HouseId[],
    anomalyType: AnomalyType,
    priority: IncidentPriority,
    detectedMinutesAgo: number,
    decisions: readonly SupervisorDecision[],
  ): Incident =>
    makeIncident({
      id,
      source: 'ai_detection',
      status,
      nodeId,
      affectedHouseIds,
      anomalyType,
      priority,
      detectedAtMs: ago(detectedMinutesAgo),
      decisions,
      linkedRequestId: null,
      scenarioInstanceId: null,
    });

  const one = (hood: NodeId, loadClass: HouseLoadClass, nth = 0): [NodeId, readonly HouseId[]] => {
    const id = houseIn(hood, loadClass, nth);
    return [id, [id]];
  };
  const several = (hood: NodeId, count: number): [NodeId, readonly HouseId[]] => [
    hood,
    housesUnder(hood).slice(0, count).map((h) => h.id),
  ];

  return [
    // Awaiting a decision
    ai('INC-2043', 'awaiting_decision', ...one('nb_el_ain', 'high_load'), 'overload', 'high', 24, []),
    ai('INC-2044', 'awaiting_decision', ...one('nb_ghannouch', 'high_load'), 'voltage_sag', 'high', 51, []),
    ai('INC-2045', 'awaiting_decision', ...one('nb_nefta', 'prosumer'), 'reverse_flow', 'medium', 66, []),
    ai('INC-2046', 'awaiting_decision', ...one('nb_zarzouna', 'standard'), 'voltage_swell', 'medium', 93, []),
    ai('INC-2047', 'awaiting_decision', ...one('nb_haffouz', 'standard'), 'communication_loss', 'low', 140, []),
    ai('INC-2048', 'awaiting_decision', ...one('nb_hammamet', 'high_load'), 'consumption_spike', 'medium', 17, []),
    // Approved (confirmed fault or outage)
    ai('INC-2049', 'approved', ...several('nb_metlaoui', 4), 'outage', 'critical', 47, [
      approve(ago, 39, 'Feeder breaker tripped at the phosphate-zone recloser. Crew en route.'),
    ]),
    ai('INC-2050', 'approved', ...one('nb_ksar_hellal', 'high_load'), 'overload', 'critical', 128, [
      approve(ago, 115, 'Textile workshop on a residential contract. Transformer loading confirmed on SCADA.'),
    ]),
    ai('INC-2051', 'approved', ...one('nb_zarzis', 'prosumer'), 'reverse_flow', 'high', 205, [
      approve(ago, 188, 'Export exceeds the registered PV capacity. Inverter settings to be checked.'),
    ]),
    // Dispatched (under investigation)
    ai('INC-2052', 'dispatched', ...one('nb_hammam_lif', 'standard'), 'meter_tamper_suspected', 'high', 7 * HOUR_MIN, [
      dispatch(ago, 6 * HOUR_MIN, 'Inspector Nadia K. assigned for this afternoon.'),
    ]),
    ai('INC-2053', 'dispatched', ...one('nb_feriana', 'standard', 1), 'voltage_sag', 'medium', 9 * HOUR_MIN, [
      dispatch(ago, 8 * HOUR_MIN, 'Long rural LV line. Crew to check the tap position at the pole transformer.'),
    ]),
    ai('INC-2054', 'dispatched', ...several('nb_ain_draham', 3), 'outage', 'critical', 4 * HOUR_MIN, [
      approve(ago, 4 * HOUR_MIN - 12, 'Storm damage reported on the Aïn Draham mountain line.'),
      dispatch(ago, 3 * HOUR_MIN, 'Line crew dispatched with a 4x4 unit; access road partly blocked.'),
    ]),
    // Resolved history
    ai('INC-2055', 'resolved', ...one('nb_remada', 'standard'), 'communication_loss', 'low', DAY_MIN + 5 * HOUR_MIN, [
      dispatch(ago, DAY_MIN + 3 * HOUR_MIN, 'GSM coverage gap suspected. Technician to install an external antenna.'),
      resolve(ago, 20 * HOUR_MIN, 'External antenna fitted. Meter reporting every 15 minutes again.'),
    ]),
    ai('INC-2056', 'resolved', ...one('nb_dahmani', 'standard'), 'voltage_sag', 'medium', 2 * DAY_MIN + 2 * HOUR_MIN, [
      approve(ago, 2 * DAY_MIN + HOUR_MIN, null),
      resolve(ago, 2 * DAY_MIN - 3 * HOUR_MIN, 'Loose neutral connection repaired at the service drop.'),
    ]),
    ai('INC-2057', 'resolved', ...one('nb_douar_hicher', 'high_load'), 'overload', 'high', 3 * DAY_MIN + 6 * HOUR_MIN, [
      approve(ago, 3 * DAY_MIN + 5 * HOUR_MIN, null),
      resolve(ago, 3 * DAY_MIN, 'Load rebalanced across phases at the distribution cabinet.'),
    ]),
    // Rejected after human review
    ai('INC-2058', 'rejected', ...one('nb_douz', 'prosumer'), 'reverse_flow', 'medium', 5 * HOUR_MIN, [
      reject(ago, 4 * HOUR_MIN + 30, 'Midday export matches the registered PV contract. Expected behaviour.'),
    ]),
    ai('INC-2059', 'rejected', ...one('nb_makthar', 'high_load'), 'consumption_spike', 'low', 11 * HOUR_MIN, [
      reject(ago, 10 * HOUR_MIN, 'Seasonal olive-oil pressing at a registered workshop; consistent with its contract.'),
    ]),
  ];
}

/** Audit entries for every seeded supervisor decision. */
function decisionAudits(incidents: readonly Incident[], nowMs: number): AuditSeedRow[] {
  return incidents.flatMap((incident) =>
    incident.decisions.map((decision): AuditSeedRow => [
      Math.round((nowMs - Date.parse(decision.decidedAt)) / MINUTE_MS),
      decision.decidedBy,
      DECISION_AUDIT_ACTION[decision.kind],
      'incident',
      incident.id,
      decision.comment,
    ]),
  );
}

type AuditSeedRow = readonly [number, DemoUserId, AuditLogEntry['action'], AuditTargetType, string, string | null];

export function createBaselineData(nowMs: number): DemoDataState {
  const ago = (minutes: number): number => nowMs - minutes * MINUTE_MS;

  const regional = regionalIncidents(ago);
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
    // Older client history for house_03.
    makeIncident({
      id: 'INC-2011',
      source: 'client_request',
      status: 'resolved',
      nodeId: 'house_03',
      affectedHouseIds: ['house_03'],
      anomalyType: 'reported_issue',
      priority: 'medium',
      detectedAtMs: ago(38 * DAY_MIN + 6 * HOUR_MIN),
      decisions: [
        dispatch(ago, 38 * DAY_MIN + 4 * HOUR_MIN, 'Voltage logger installed at the meter for 48 hours.'),
        resolve(ago, 35 * DAY_MIN, 'Loose connection tightened at the street cabinet. Voltage stable since.'),
      ],
      linkedRequestId: 'REQ-1004',
      scenarioInstanceId: null,
    }),
    makeIncident({
      id: 'INC-1987',
      source: 'client_request',
      status: 'resolved',
      nodeId: 'house_03',
      affectedHouseIds: ['house_03'],
      anomalyType: 'reported_issue',
      priority: 'high',
      detectedAtMs: ago(96 * DAY_MIN + 3 * HOUR_MIN),
      decisions: [
        dispatch(ago, 96 * DAY_MIN + 2 * HOUR_MIN, 'Crew sent to the Riad El Andalous feeder.'),
        resolve(ago, 96 * DAY_MIN - 1 * HOUR_MIN, 'Blown fuse replaced on the LV feeder. Supply restored to the street.'),
      ],
      linkedRequestId: 'REQ-1002',
      scenarioInstanceId: null,
    }),
    ...regional,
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
    {
      id: 'REQ-1004',
      clientUserId: CLIENT,
      houseId: 'house_03',
      category: 'voltage_fluctuation',
      description: 'Lights flicker every evening and the fridge restarts several times.',
      reportedUrgency: 'normal',
      status: 'resolved',
      createdAt: iso(ago(38 * DAY_MIN + 6 * HOUR_MIN + 1)),
      updatedAt: iso(ago(35 * DAY_MIN)),
      supervisorNote: 'Loose connection tightened at the street cabinet. Voltage stable since.',
      handledBy: SUPERVISOR,
      linkedIncidentId: 'INC-2011',
    },
    {
      id: 'REQ-1002',
      clientUserId: CLIENT,
      houseId: 'house_03',
      category: 'power_outage',
      description: 'No power in the whole house and the neighbours are also affected.',
      reportedUrgency: 'urgent',
      status: 'resolved',
      createdAt: iso(ago(96 * DAY_MIN + 3 * HOUR_MIN + 1)),
      updatedAt: iso(ago(96 * DAY_MIN - 1 * HOUR_MIN)),
      supervisorNote: 'Blown fuse replaced on the LV feeder. Supply restored to the street.',
      handledBy: SUPERVISOR,
      linkedIncidentId: 'INC-1987',
    },
  ];

  const coreAuditSeed: readonly AuditSeedRow[] = [
    [3 * 24 * 60 + 41, CLIENT, 'client_request_submitted', 'client_request', 'REQ-1007', null],
    [3 * 24 * 60 - 25, SUPERVISOR, 'client_request_dispatched', 'client_request', 'REQ-1007', 'Technician scheduled for tomorrow morning.'],
    [2 * 24 * 60 + 15, SUPERVISOR, 'client_request_resolved', 'client_request', 'REQ-1007', 'Meter communication module replaced. Readings are back to normal.'],
    [498, SUPERVISOR, 'incident_rejected', 'incident', 'INC-2039', 'Meter was replaced yesterday; a reporting gap during commissioning is expected.'],
    [301, SUPERVISOR, 'incident_dispatched', 'incident', 'INC-2035', 'Inspector Karim H. assigned, on site before 16:00.'],
    [164, SUPERVISOR, 'incident_approved', 'incident', 'INC-2038', 'Confirmed against feeder SCADA readings. Crew booked for first slot.'],
    [110, SUPERVISOR, 'incident_approved', 'incident', 'INC-2033', null],
    [96 * DAY_MIN + 3 * HOUR_MIN + 1, CLIENT, 'client_request_submitted', 'client_request', 'REQ-1002', null],
    [96 * DAY_MIN + 2 * HOUR_MIN, SUPERVISOR, 'client_request_dispatched', 'client_request', 'REQ-1002', 'Crew sent to the Riad El Andalous feeder.'],
    [96 * DAY_MIN - HOUR_MIN, SUPERVISOR, 'client_request_resolved', 'client_request', 'REQ-1002', 'Blown fuse replaced on the LV feeder. Supply restored to the street.'],
    [38 * DAY_MIN + 6 * HOUR_MIN + 1, CLIENT, 'client_request_submitted', 'client_request', 'REQ-1004', null],
    [38 * DAY_MIN + 4 * HOUR_MIN, SUPERVISOR, 'client_request_dispatched', 'client_request', 'REQ-1004', 'Voltage logger installed at the meter for 48 hours.'],
    [35 * DAY_MIN, SUPERVISOR, 'client_request_resolved', 'client_request', 'REQ-1004', 'Loose connection tightened at the street cabinet. Voltage stable since.'],
  ];
  // Oldest first, so audit ids grow with time.
  const auditSeed = [...coreAuditSeed, ...decisionAudits(regional, nowMs)].sort(
    (a, b) => b[0] - a[0],
  );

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
      incident: 2060,
      audit: auditSeed.length + 1,
      dataset: 1,
      scenario: 1,
    },
    createdAt: iso(nowMs),
  };
}
