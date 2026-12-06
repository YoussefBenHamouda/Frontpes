/**
 * STEG EnergyMind / Sypen — View Models
 * ---------------------------------------------------------------------------
 * The frontend owns these types. Every UI component consumes them through
 * `IDataService` (src/services/dataService.ts); adapters (mock now, FastAPI
 * later) are responsible for mapping their wire formats INTO these shapes.
 *
 * Conventions
 * - Enumerations are declared once as `readonly` tuples and the union type is
 *   derived from them, so UI code can iterate (legends, filters, CSV checks)
 *   without duplicating literals.
 * - Timestamps are ISO-8601 UTC strings.
 * - `null` means "not available / not measured" and must render as an empty
 *   state — never as a fabricated number.
 * - UI chrome strings live in src/i18n/translations.ts. Narrative text that a
 *   backend would produce (AI explanations, scenario descriptions, similar-case
 *   outcomes) travels as `LocalizedText` and is resolved by the i18n layer.
 * - User-typed text (request descriptions, supervisor comments) is a plain
 *   `string` and is never translated.
 */

/* ========================================================================= */
/* Primitives                                                                */
/* ========================================================================= */

/** ISO-8601 UTC timestamp, e.g. "2026-12-04T14:00:00.000Z". */
export type IsoDateTime = string;
/** Calendar month, "YYYY-MM". */
export type YearMonth = string;

export type NodeId = string;
/** House node id, e.g. "house_08". */
export type HouseId = NodeId;
export type MeterId = string;
export type IncidentId = string;
export type RequestId = string;
export type AuditLogId = string;
export type SimilarCaseId = string;
export type DatasetId = string;
export type ScenarioInstanceId = string;

/** Bilingual text produced by a data source (not UI chrome). */
export interface LocalizedText {
  readonly en: string;
  readonly fr: string;
  readonly ar: string;
}

/* ========================================================================= */
/* Preferences                                                               */
/* ========================================================================= */

export const LANGUAGES = ['en', 'fr', 'ar'] as const;
export type Language = (typeof LANGUAGES)[number];

export const THEME_MODES = ['light', 'dark'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

/** Persisted under `state.preferences` — survives "Reset Demo Data". */
export interface UiPreferences {
  readonly theme: ThemeMode;
  readonly language: Language;
}

/* ========================================================================= */
/* Provenance & verification                                                 */
/* ========================================================================= */

/**
 * Where a value comes from. Rendered as a badge wherever data is shown.
 * - measured:     read from a whole-house meter or grid telemetry
 * - estimated:    derived by a documented formula from measured data
 * - simulated:    demo/test data (historical back-fill, scenarios, health)
 * - ai_generated: produced by a model (detections, explanations, priorities)
 */
export const PROVENANCES = ['measured', 'estimated', 'simulated', 'ai_generated'] as const;
export type Provenance = (typeof PROVENANCES)[number];

/** Separates model output from decisions a human has confirmed. */
export const VERIFICATION_STATES = ['ai_assessment', 'human_verified'] as const;
export type VerificationState = (typeof VERIFICATION_STATES)[number];

/* ========================================================================= */
/* Node state system (6 mandatory states)                                    */
/* ========================================================================= */

/** Ordered for legends: healthy → needs attention → worst, then prosumer. */
export const NODE_STATES = [
  'normal',
  'ai_anomaly',
  'confirmed_fault',
  'power_off',
  'under_investigation',
  'prosumer_exporting',
] as const;
export type NodeState = (typeof NODE_STATES)[number];

/**
 * Severity rank used to derive an area's rolled-up state from its children
 * (highest rank wins). Prosumer is a healthy state, ranked just above normal.
 */
export const NODE_STATE_SEVERITY: Readonly<Record<NodeState, number>> = {
  normal: 0,
  prosumer_exporting: 1,
  under_investigation: 2,
  ai_anomaly: 3,
  confirmed_fault: 4,
  power_off: 5,
};

export type NodeStateCounts = Readonly<Record<NodeState, number>>;

/**
 * Every `data-tone` value understood by src/index.css.
 * Node states + neutral/primary + provenance kinds.
 */
export type UiTone = NodeState | Provenance | 'neutral' | 'primary';

/* ========================================================================= */
/* Demo users & roles                                                        */
/* ========================================================================= */

export const ROLES = ['client', 'supervisor', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const DEMO_USER_IDS = [
  'user_client_youssef',
  'user_supervisor_amine',
  'user_admin_sarra',
] as const;
export type DemoUserId = (typeof DEMO_USER_IDS)[number];

export interface DemoUser {
  readonly id: DemoUserId;
  readonly role: Role;
  /** Proper name — not translated. */
  readonly fullName: string;
  readonly initials: string;
  /** The client's metered house; `null` for staff accounts. */
  readonly houseId: HouseId | null;
  /** Home region shown in the client hero; `null` for national-scope staff. */
  readonly regionId: NodeId | null;
}

/** Frontend-only simulated session (no credentials, no tokens). */
export interface DemoSession {
  readonly userId: DemoUserId;
  readonly startedAt: IsoDateTime;
}

/* ========================================================================= */
/* Grid hierarchy                                                            */
/* ========================================================================= */

/** Tunisia > Region (governorate) > Neighborhood > House. */
export const NODE_LEVELS = ['country', 'region', 'neighborhood', 'house'] as const;
export type NodeLevel = (typeof NODE_LEVELS)[number];
export type AreaLevel = Exclude<NodeLevel, 'house'>;

/**
 * Whole-house smart-meter telemetry. Only values a single household meter
 * can report — no room-level or appliance-level data exists in this model.
 */
export interface HouseTelemetry {
  readonly meterId: MeterId;
  readonly lastReadingAt: IsoDateTime | null;
  /** Instantaneous import power at the meter. */
  readonly activePowerKw: number | null;
  readonly voltageV: number | null;
  /** Energy imported since local midnight. */
  readonly todayEnergyKwh: number | null;
  /** Instantaneous export to the grid; `null` for non-prosumers. */
  readonly exportPowerKw: number | null;
  /** Energy exported over the trailing 24 h; `null` for non-prosumers. */
  readonly exportedLast24hKwh: number | null;
  readonly provenance: Provenance;
}

/**
 * Map position of a node (WGS84).
 * - approximate:  a real place (delegation centre, substation site), positioned approximately
 * - illustrative: a generated layout (house lots, street blocks); there is no real street geometry
 */
export interface NodeGeo {
  readonly lng: number;
  readonly lat: number;
  readonly placement: 'approximate' | 'illustrative';
}

/** Dominant energy character of a governorate, which drives its demo load and solar profile. */
export const REGION_ENERGY_PROFILES = ['urban_commercial', 'industrial_port', 'solar_prosumer', 'agri_residential'] as const;
export type RegionEnergyProfile = (typeof REGION_ENERGY_PROFILES)[number];

/** Contract-level class of a connection, set from the meter contract rather than inferred from load. */
export const HOUSE_LOAD_CLASSES = ['standard', 'high_load', 'prosumer'] as const;
export type HouseLoadClass = (typeof HOUSE_LOAD_CLASSES)[number];

/**
 * Street block a house lot belongs to: lots are grouped along short street
 * segments so a map can place them in rows facing a street (illustrative).
 */
export interface StreetBlockRef {
  readonly blockId: string;
  /** Street bearing in degrees clockwise from north. */
  readonly bearingDeg: number;
  /** 0 = lots on the left of the street, 1 = lots on the right. */
  readonly side: 0 | 1;
  /** Lot order along the street, starting at 0. */
  readonly slot: number;
}

/** Feeding infrastructure for an area (illustrative topology, named after its place). */
export interface FeederInfo {
  readonly substationName: string;
  readonly substationGeo: NodeGeo;
  readonly feederId: string;
}

/**
 * MV/LV distribution transformer serving a neighbourhood (illustrative: the
 * rating is the smallest standard size covering the area's rated capacity).
 */
export interface TransformerInfo {
  readonly transformerId: string;
  readonly ratingKva: number;
  readonly kind: 'mv_lv';
}

interface GridNodeBase {
  readonly id: NodeId;
  readonly level: NodeLevel;
  /** Proper noun (place name or house label) — not translated. */
  readonly name: string;
  readonly parentId: NodeId | null;
  readonly childIds: readonly NodeId[];
  /** Houses: own state. Areas: rolled-up worst state by NODE_STATE_SEVERITY. */
  readonly state: NodeState;
  /** Map position; optional so a backend can omit it. */
  readonly geo?: NodeGeo;
}

export interface HouseNode extends GridNodeBase {
  readonly level: 'house';
  readonly childIds: readonly [];
  readonly isProsumer: boolean;
  /** Registered PV capacity from the prosumer contract; `null` if none. */
  readonly installedPvKwp: number | null;
  readonly telemetry: HouseTelemetry;
  readonly activeIncidentId: IncidentId | null;
  readonly loadClass?: HouseLoadClass;
  readonly block?: StreetBlockRef;
}

export interface AreaNode extends GridNodeBase {
  readonly level: AreaLevel;
  /** Regions only: ISO 3166-2:TN code, e.g. "TN-61". */
  readonly isoCode?: string;
  /** Regions only. */
  readonly energyProfile?: RegionEnergyProfile;
  /** Regions: main substation. Neighbourhoods: the feeder that supplies them. */
  readonly feeder?: FeederInfo;
  /** Neighbourhoods only: the MV/LV transformer feeding the street blocks. */
  readonly transformer?: TransformerInfo;
  readonly houseCount: number;
  readonly stateCounts: NodeStateCounts;
  /** Sum of child import power (feeder telemetry). */
  readonly totalLoadKw: number | null;
  /** Sum of prosumer generation in this area. */
  readonly greenGenerationKw: number | null;
  /** Rated capacity of the feeding infrastructure. */
  readonly capacityKw: number | null;
  readonly provenance: Provenance;
}

export type GridNode = HouseNode | AreaNode;

/**
 * Where a dataset comes from. `demo_seed` marks the deterministic frontend
 * demo data served by the mock adapter. A real backend reports `live`.
 */
export interface DatasetInfo {
  readonly origin: 'demo_seed' | 'live';
  /** Seed of the deterministic generator; `null` for live data. */
  readonly seed: number | null;
  readonly version: string;
}

export interface GridSnapshot {
  readonly generatedAt: IsoDateTime;
  readonly rootId: NodeId;
  readonly nodes: Readonly<Record<NodeId, GridNode>>;
  readonly dataset?: DatasetInfo;
}

export interface BreadcrumbItem {
  readonly nodeId: NodeId;
  readonly name: string;
  readonly level: NodeLevel;
}

export interface NodeSearchResult {
  readonly nodeId: NodeId;
  readonly name: string;
  readonly level: NodeLevel;
  readonly state: NodeState;
  /** Root → result, inclusive. */
  readonly path: readonly BreadcrumbItem[];
}

/** Aggregate Stats Bar for the currently focused area. */
export interface AreaAggregate {
  readonly nodeId: NodeId;
  readonly houseCount: number;
  readonly stateCounts: NodeStateCounts;
  readonly totalLoadKw: number | null;
  readonly capacityKw: number | null;
  /** totalLoadKw / capacityKw × 100, `null` if either is unknown. */
  readonly loadPct: number | null;
  readonly greenGenerationKw: number | null;
  readonly exportingHouses: number;
  readonly openIncidents: number;
  readonly provenance: Provenance;
}

/* ========================================================================= */
/* Client portal                                                             */
/* ========================================================================= */

export const REGIONAL_STATUS_LEVELS = ['normal', 'disturbed', 'outage'] as const;
export type RegionalStatusLevel = (typeof REGIONAL_STATUS_LEVELS)[number];

export interface RegionalStatus {
  readonly regionId: NodeId;
  readonly regionName: string;
  readonly level: RegionalStatusLevel;
  readonly updatedAt: IsoDateTime;
  readonly provenance: Provenance;
}

export interface ClientKpis {
  readonly houseId: HouseId;
  readonly asOf: IsoDateTime;
  readonly todayKwh: number | null;
  readonly weekKwh: number | null;
  /** Change vs. same time yesterday, in percent. */
  readonly todayVsYesterdayPct: number | null;
  /** Change vs. previous 7 days, in percent. */
  readonly weekVsPreviousPct: number | null;
  readonly provenance: Provenance;
}

export const CONSUMPTION_VIEWS = ['daily', 'weekly', 'monthly'] as const;
export type ConsumptionView = (typeof CONSUMPTION_VIEWS)[number];

export const TIME_BUCKETS = ['hour', 'day', 'month', 'year'] as const;
export type TimeBucket = (typeof TIME_BUCKETS)[number];

/** One whole-house energy bucket. */
export interface ConsumptionPoint {
  /** Start of the bucket. */
  readonly start: IsoDateTime;
  readonly kwh: number | null;
  readonly isPeak: boolean;
  readonly provenance: Provenance;
}

export interface PeakCallout {
  readonly start: IsoDateTime;
  readonly bucket: TimeBucket;
  readonly kwh: number;
  /** Share of the period's total consumed in this bucket, 0–100. */
  readonly shareOfTotalPct: number;
}

/**
 * - daily   → 24 hourly buckets for today
 * - weekly  → 7 daily buckets
 * - monthly → 30 daily buckets
 */
export interface ConsumptionSeries {
  readonly houseId: HouseId;
  readonly view: ConsumptionView;
  readonly bucket: TimeBucket;
  readonly points: readonly ConsumptionPoint[];
  readonly totalKwh: number | null;
  readonly averageKwh: number | null;
  readonly peak: PeakCallout | null;
}

/* --- Green Energy Advisor (educational simulator) ----------------------- */

/** Panels on the roof: free choice, presets are only shortcuts. */
export const PANEL_COUNT_RANGE = { min: 0, max: 24, step: 1 } as const;
export const PANEL_COUNT_PRESETS = [6, 12, 18] as const;

export const PANEL_WATTAGES = [400, 450, 550] as const;
export type PanelWattage = (typeof PANEL_WATTAGES)[number];

/** Typical module footprint (m²) for each rating. */
export const PANEL_AREA_M2: Readonly<Record<PanelWattage, number>> = { 400: 1.95, 450: 2.1, 550: 2.58 };

export const ROOF_ORIENTATIONS = ['south', 'south_east_west', 'east_west'] as const;
export type RoofOrientation = (typeof ROOF_ORIENTATIONS)[number];

export const BATTERY_SIZE_RANGE_KWH = { min: 0, max: 30, step: 1 } as const;

export interface SolarAdvisorInput {
  /** Clamped to PANEL_COUNT_RANGE. */
  readonly panelCount: number;
  readonly panelWattage: PanelWattage;
  readonly orientation: RoofOrientation;
  readonly batteryEnabled: boolean;
  /** Ignored when `batteryEnabled` is false; clamped to BATTERY_SIZE_RANGE_KWH. */
  readonly batteryKwh: number;
}

/** Indicative, educational estimate only — always badged "Estimated". No costs or tariffs. */
export interface SolarAdvisorEstimate {
  readonly input: SolarAdvisorInput;
  readonly capacityKwp: number;
  readonly panelAreaM2: number;
  readonly annualProductionKwh: number;
  /** Solar used by the home as it is produced. */
  readonly directSelfUseKwh: number;
  /** Solar stored in the battery and used later by the home. */
  readonly batteryToHomeKwh: number;
  readonly exportKwh: number;
  readonly gridImportKwh: number;
  readonly selfConsumptionPct: number;
  /** Share of the 18:00–22:00 household use covered by solar or the battery. */
  readonly eveningCoveragePct: number;
  readonly co2AvoidedKgPerYear: number;
  /** The household's typical annual consumption used as the basis (derived from meter readings). */
  readonly basisAnnualConsumptionKwh: number;
  readonly provenance: Extract<Provenance, 'estimated'>;
}

/* --- My Energy Report ---------------------------------------------------- */

/** Generic, behaviour-level tips. Copy lives in translations.ts. */
export const ECO_TIP_IDS = [
  'shift_to_off_peak',
  'reduce_standby',
  'water_heater_timer',
  'cooling_setpoint',
  'watch_peak_days',
  'explore_solar',
] as const;
export type EcoTipId = (typeof ECO_TIP_IDS)[number];

export interface MonthlyTrendPoint {
  readonly month: YearMonth;
  readonly kwh: number | null;
  readonly provenance: Provenance;
}

export interface MonthlyEnergyReport {
  readonly houseId: HouseId;
  readonly month: YearMonth;
  readonly totalKwh: number | null;
  readonly previousMonthKwh: number | null;
  readonly changePct: number | null;
  readonly dailyAverageKwh: number | null;
  readonly peakDay: { readonly date: IsoDateTime; readonly kwh: number } | null;
  /** Share of monthly energy used during the tariff peak window, 0–100. */
  readonly peakWindowSharePct: number | null;
  /** Neighborhood median from feeder data — estimated, may be unavailable. */
  readonly neighborhoodMedianKwh: number | null;
  /** 0–100 efficiency score derived from the above; estimated. */
  readonly efficiencyScore: number | null;
  readonly trend: readonly MonthlyTrendPoint[];
  readonly tipIds: readonly EcoTipId[];
  readonly provenance: Provenance;
}

/* ========================================================================= */
/* Client requests (Client ↔ Supervisor live loop)                           */
/* ========================================================================= */

export const REQUEST_CATEGORIES = [
  'power_outage',
  'voltage_fluctuation',
  'meter_issue',
  'solar_export_issue',
  'safety_hazard',
  'other',
] as const;
export type RequestCategory = (typeof REQUEST_CATEGORIES)[number];

/** The client's own perception of urgency — distinct from AI priority. */
export const REPORTED_URGENCIES = ['low', 'normal', 'urgent'] as const;
export type ReportedUrgency = (typeof REPORTED_URGENCIES)[number];

export const REQUEST_STATUSES = ['submitted', 'dispatched', 'resolved'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export interface ClientRequest {
  readonly id: RequestId;
  readonly clientUserId: DemoUserId;
  readonly houseId: HouseId;
  readonly category: RequestCategory;
  readonly description: string;
  readonly reportedUrgency: ReportedUrgency;
  readonly status: RequestStatus;
  readonly createdAt: IsoDateTime;
  readonly updatedAt: IsoDateTime;
  /** Latest note written by the supervisor; shown to the client. */
  readonly supervisorNote: string | null;
  readonly handledBy: DemoUserId | null;
  /** Incident created from this request (carries the AI priority). */
  readonly linkedIncidentId: IncidentId | null;
}

export interface NewClientRequestInput {
  readonly category: RequestCategory;
  readonly description: string;
  readonly reportedUrgency: ReportedUrgency;
}

export const REQUEST_UPDATE_ACTIONS = ['dispatch', 'resolve'] as const;
export type RequestUpdateAction = (typeof REQUEST_UPDATE_ACTIONS)[number];

export interface RequestUpdateInput {
  readonly requestId: RequestId;
  readonly action: RequestUpdateAction;
  readonly note: string;
}

/* ========================================================================= */
/* Incidents & AI assessment                                                 */
/* ========================================================================= */

/** AI-assigned only — there is no manual priority input anywhere in the UI. */
export const INCIDENT_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export type IncidentPriority = (typeof INCIDENT_PRIORITIES)[number];

export const INCIDENT_SOURCES = ['ai_detection', 'client_request', 'simulated_scenario'] as const;
export type IncidentSource = (typeof INCIDENT_SOURCES)[number];

export const INCIDENT_STATUSES = [
  'awaiting_decision',
  'approved',
  'dispatched',
  'resolved',
  'rejected',
] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const ANOMALY_TYPES = [
  'overload',
  'outage',
  'voltage_sag',
  'voltage_swell',
  'consumption_spike',
  'reverse_flow',
  'meter_tamper_suspected',
  'communication_loss',
  'safety_hazard',
  'reported_issue',
] as const;
export type AnomalyType = (typeof ANOMALY_TYPES)[number];

export const PROPOSED_ACTIONS = [
  'dispatch_inspection',
  'remote_reconfiguration',
  'monitor',
  'notify_client',
] as const;
export type ProposedAction = (typeof PROPOSED_ACTIONS)[number];

/** Plain-language contributing factor (no raw SHAP values are exposed). */
export interface ContributingFactor {
  readonly rank: 1 | 2 | 3;
  /** Relative influence 0–1, for a simple bar; not a SHAP value. */
  readonly weight: number;
  readonly text: LocalizedText;
}

export interface AiAssessment {
  readonly modelVersion: string;
  /** Calibrated confidence, 0–1. */
  readonly confidence: number;
  readonly priority: IncidentPriority;
  readonly anomalyType: AnomalyType;
  readonly headline: LocalizedText;
  readonly explanation: LocalizedText;
  /** At most 3, ordered by rank. */
  readonly topFactors: readonly ContributingFactor[];
  readonly proposedAction: ProposedAction;
  readonly recommendation: LocalizedText;
  readonly assessedAt: IsoDateTime;
  readonly provenance: Extract<Provenance, 'ai_generated'>;
  readonly verification: Extract<VerificationState, 'ai_assessment'>;
}

export interface SimilarCase {
  readonly id: SimilarCaseId;
  readonly title: LocalizedText;
  readonly occurredAt: IsoDateTime;
  /** Place name — not translated. */
  readonly locationName: string;
  /** 0–100. */
  readonly similarityPct: number;
  readonly outcome: LocalizedText;
  readonly resolutionMinutes: number | null;
}

/* --- Supervisor decisions (human-verified) ------------------------------ */

export const DECISION_KINDS = ['approve', 'dispatch_inspection', 'reject_override', 'resolve'] as const;
export type DecisionKind = (typeof DECISION_KINDS)[number];

interface DecisionBase {
  readonly decidedBy: DemoUserId;
  readonly decidedAt: IsoDateTime;
  readonly verification: Extract<VerificationState, 'human_verified'>;
}

export interface ApproveDecision extends DecisionBase {
  readonly kind: 'approve';
  readonly comment: string | null;
}

/** Moves the node to `under_investigation`. */
export interface DispatchDecision extends DecisionBase {
  readonly kind: 'dispatch_inspection';
  readonly comment: string | null;
}

export interface RejectDecision extends DecisionBase {
  readonly kind: 'reject_override';
  /** Mandatory, non-empty after trimming. */
  readonly comment: string;
  /** Flags the AI-assigned priority as wrong for model feedback. */
  readonly flagAiPriority: boolean;
}

/** Closes an approved or dispatched incident once the field work is done. */
export interface ResolveDecision extends DecisionBase {
  readonly kind: 'resolve';
  readonly comment: string | null;
}

export type SupervisorDecision = ApproveDecision | DispatchDecision | RejectDecision | ResolveDecision;

export type SupervisorDecisionInput =
  | { readonly incidentId: IncidentId; readonly kind: 'approve'; readonly comment: string | null }
  | {
      readonly incidentId: IncidentId;
      readonly kind: 'dispatch_inspection';
      readonly comment: string | null;
    }
  | {
      readonly incidentId: IncidentId;
      readonly kind: 'reject_override';
      readonly comment: string;
      readonly flagAiPriority: boolean;
    }
  | { readonly incidentId: IncidentId; readonly kind: 'resolve'; readonly comment: string | null };

/** Display location (proper nouns, not translated). */
export interface IncidentLocation {
  readonly nodeName: string;
  readonly neighborhoodName: string | null;
  readonly regionName: string;
}

export interface Incident {
  readonly id: IncidentId;
  readonly source: IncidentSource;
  readonly status: IncidentStatus;
  /** Most specific affected node (house or area). */
  readonly nodeId: NodeId;
  /** Houses whose node state this incident drives (one for house incidents). */
  readonly affectedHouseIds: readonly HouseId[];
  readonly regionId: NodeId;
  readonly location: IncidentLocation;
  readonly detectedAt: IsoDateTime;
  readonly updatedAt: IsoDateTime;
  /** Simulated AI assessment — never merged with human decisions. */
  readonly ai: AiAssessment;
  readonly similarCases: readonly SimilarCase[];
  /** Chronological human decisions; empty while awaiting decision. */
  readonly decisions: readonly SupervisorDecision[];
  readonly linkedRequestId: RequestId | null;
  readonly scenarioInstanceId: ScenarioInstanceId | null;
}

export interface IncidentFilter {
  readonly statuses?: readonly IncidentStatus[];
  readonly priorities?: readonly IncidentPriority[];
  readonly sources?: readonly IncidentSource[];
  readonly regionId?: NodeId;
  /** Free-text match on id, node name, headline. */
  readonly query?: string;
}

/* ========================================================================= */
/* Capacity & green-energy curve                                             */
/* ========================================================================= */

export const CAPACITY_RANGES = ['24h', '7d', '30d', '1y', '10y'] as const;
export type CapacityRange = (typeof CAPACITY_RANGES)[number];

/** Aggregation bucket used per range. */
export const CAPACITY_RANGE_BUCKET: Readonly<Record<CapacityRange, TimeBucket>> = {
  '24h': 'hour',
  '7d': 'hour',
  '30d': 'day',
  '1y': 'month',
  '10y': 'year',
};

export const CAPACITY_SERIES_KEYS = [
  'gridLoadPct',
  'greenProducedKw',
  'surplusExportedKw',
  'netGridConsumptionKw',
] as const;
export type CapacitySeriesKey = (typeof CAPACITY_SERIES_KEYS)[number];

export interface CapacityPoint {
  /** Start of the aggregation bucket. */
  readonly timestamp: IsoDateTime;
  readonly gridLoadPct: number | null;
  readonly greenProducedKw: number | null;
  readonly surplusExportedKw: number | null;
  readonly netGridConsumptionKw: number | null;
  readonly exportingHouses: number | null;
  readonly provenance: Provenance;
}

export interface CapacitySeries {
  readonly scopeNodeId: NodeId;
  readonly range: CapacityRange;
  readonly bucket: TimeBucket;
  /** The dashed limit line (percent). */
  readonly capacityLimitPct: number;
  readonly points: readonly CapacityPoint[];
  /** First bucket backed by measured telemetry; earlier points are simulated. `null` = none measured. */
  readonly measuredFrom: IsoDateTime | null;
}

/* ========================================================================= */
/* Admin: agent pipeline, platform health, audit                             */
/* ========================================================================= */

export const PIPELINE_STEPS = ['detection', 'confidence_calibration', 'evidence', 'narrator'] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];

export const PIPELINE_STEP_STATUSES = ['pending', 'running', 'succeeded', 'failed', 'skipped'] as const;
export type PipelineStepStatus = (typeof PIPELINE_STEP_STATUSES)[number];

export interface PipelineStepRun {
  readonly step: PipelineStep;
  readonly status: PipelineStepStatus;
  readonly startedAt: IsoDateTime | null;
  readonly durationMs: number | null;
  readonly componentVersion: string;
  readonly detail: LocalizedText;
}

export interface AgentPipelineRun {
  readonly runId: string;
  readonly incidentId: IncidentId;
  readonly startedAt: IsoDateTime;
  readonly totalDurationMs: number | null;
  /** Always in PIPELINE_STEPS order. */
  readonly steps: readonly PipelineStepRun[];
  readonly provenance: Extract<Provenance, 'simulated'>;
}

export const PLATFORM_SERVICE_IDS = [
  'feeder_service',
  'graph_neo4j',
  'qdrant_cases_index',
  'detector_v4',
  'approvals_engine',
] as const;
export type PlatformServiceId = (typeof PLATFORM_SERVICE_IDS)[number];

export const SERVICE_HEALTH_STATUSES = ['operational', 'degraded', 'down'] as const;
export type ServiceHealthStatus = (typeof SERVICE_HEALTH_STATUSES)[number];

export interface ServiceHealth {
  readonly serviceId: PlatformServiceId;
  readonly status: ServiceHealthStatus;
  readonly latencyP95Ms: number | null;
  readonly uptime30dPct: number | null;
  readonly lastCheckedAt: IsoDateTime;
  readonly message: LocalizedText | null;
  readonly provenance: Extract<Provenance, 'simulated'>;
}

export const AUDIT_ACTIONS = [
  'client_request_submitted',
  'client_request_dispatched',
  'client_request_resolved',
  'incident_approved',
  'incident_dispatched',
  'incident_rejected',
  'incident_resolved',
  'ai_priority_flagged',
  'csv_imported',
  'scenario_triggered',
  'demo_reset',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_TARGET_TYPES = ['client_request', 'incident', 'grid_node', 'dataset', 'system'] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

export interface AuditLogEntry {
  readonly id: AuditLogId;
  readonly timestamp: IsoDateTime;
  readonly actorId: DemoUserId;
  readonly actorName: string;
  readonly actorRole: Role;
  readonly action: AuditAction;
  readonly targetType: AuditTargetType;
  readonly targetId: string | null;
  /** Reason / comment as typed by the actor. */
  readonly comment: string | null;
}

export interface AuditLogFilter {
  readonly query?: string;
  readonly roles?: readonly Role[];
  readonly actions?: readonly AuditAction[];
  readonly from?: IsoDateTime;
  readonly to?: IsoDateTime;
}

/* ========================================================================= */
/* Test / Simulation: CSV import                                             */
/* ========================================================================= */

/** Whole-house meter readings only. Column order of the downloadable template. */
export const CSV_COLUMNS = [
  'meter_id',
  'timestamp',
  'active_power_kw',
  'energy_kwh',
  'voltage_v',
  'export_kw',
] as const;
export type CsvColumn = (typeof CSV_COLUMNS)[number];

export const CSV_REQUIRED_COLUMNS = [
  'meter_id',
  'timestamp',
  'active_power_kw',
  'energy_kwh',
  'voltage_v',
] as const satisfies readonly CsvColumn[];

/** Larger files are refused up front to protect browser storage. */
export const CSV_MAX_DATA_ROWS = 5000;

export const CSV_ISSUE_CODES = [
  'empty_file',
  'too_many_rows',
  'missing_required_column',
  'unknown_column',
  'duplicate_column',
  'wrong_field_count',
  'empty_value',
  'invalid_number',
  'negative_value',
  'out_of_range',
  'invalid_timestamp',
  'future_timestamp',
  'unknown_meter',
  'duplicate_row',
] as const;
export type CsvIssueCode = (typeof CSV_ISSUE_CODES)[number];

export interface CsvIssue {
  /** 1-based line number in the file (header = 1); `null` for file-level issues. */
  readonly line: number | null;
  /** Column involved, or the raw header name for unknown columns; `null` if not column-specific. */
  readonly column: string | null;
  readonly code: CsvIssueCode;
  readonly rawValue: string | null;
}

export interface MeterReadingRow {
  readonly line: number;
  readonly meterId: MeterId;
  /** House matched from the meter id. */
  readonly houseId: HouseId;
  readonly timestamp: IsoDateTime;
  readonly activePowerKw: number;
  readonly energyKwh: number;
  readonly voltageV: number;
  readonly exportKw: number | null;
}

export interface RejectedCsvRow {
  readonly line: number;
  readonly rawLine: string;
  /** Every problem found on the row — rows are never silently dropped. */
  readonly issues: readonly CsvIssue[];
}

/**
 * Result of validation, shown as a preview before import.
 * Invariant: accepted.length + rejected.length === totalDataRows
 * (when there are no blocking file-level issues).
 */
export interface CsvValidationReport {
  readonly fileName: string;
  readonly fileSizeBytes: number;
  readonly detectedColumns: readonly string[];
  /** Header/file problems. If any is blocking, nothing can be imported. */
  readonly fileIssues: readonly CsvIssue[];
  readonly isImportable: boolean;
  readonly totalDataRows: number;
  readonly accepted: readonly MeterReadingRow[];
  readonly rejected: readonly RejectedCsvRow[];
  readonly validatedAt: IsoDateTime;
}

/** Accepted rows persisted in the store; cleared by "Reset Demo Data". */
export interface ImportedDataset {
  readonly id: DatasetId;
  readonly fileName: string;
  readonly importedAt: IsoDateTime;
  readonly importedBy: DemoUserId;
  readonly rows: readonly MeterReadingRow[];
  readonly rejectedCount: number;
  /** User-supplied test data — always badged as such in the UI. */
  readonly provenance: Extract<Provenance, 'simulated'>;
}

/* ========================================================================= */
/* Test / Simulation: fault scenarios                                        */
/* ========================================================================= */

export const FAULT_SCENARIO_IDS = [
  'transformer_overload',
  'feeder_outage',
  'voltage_sag',
  'prosumer_reverse_flow',
  'meter_tamper_suspected',
] as const;
export type FaultScenarioId = (typeof FAULT_SCENARIO_IDS)[number];

export interface FaultScenario {
  readonly id: FaultScenarioId;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly targetNodeId: NodeId;
  /** State applied to the target (always `ai_anomaly` or `power_off`). */
  readonly resultingState: Extract<NodeState, 'ai_anomaly' | 'power_off'>;
  readonly anomalyType: AnomalyType;
  readonly expectedPriority: IncidentPriority;
}

export interface TriggeredScenario {
  readonly instanceId: ScenarioInstanceId;
  readonly scenarioId: FaultScenarioId;
  readonly triggeredAt: IsoDateTime;
  readonly triggeredBy: DemoUserId;
  readonly incidentId: IncidentId;
  readonly affectedNodeIds: readonly NodeId[];
}

/* ========================================================================= */
/* Tiered grid hierarchy (map drill-down)                                    */
/* National → dispatch region → governorate → delegation → sector → street. */
/* Everything here is generated demo data: provenance is always `simulated`. */
/* ========================================================================= */

export const DISPATCH_REGION_IDS = ['grand_tunis', 'nord_est', 'nord_ouest', 'centre_est', 'centre_ouest', 'sud_est', 'sud_ouest'] as const;
export type DispatchRegionId = (typeof DISPATCH_REGION_IDS)[number];

export const GOVERNORATE_ARCHETYPES = ['urban_dense', 'coastal_suburban', 'interior_rural', 'saharan_oasis'] as const;
export type GovernorateArchetype = (typeof GOVERNORATE_ARCHETYPES)[number];

export const CONNECTIVITY_STATUSES = ['smart_ami', 'legacy_electrified', 'unconnected'] as const;
export type ConnectivityStatus = (typeof CONNECTIVITY_STATUSES)[number];

/**
 * Operational status of a map territory (region, governorate, delegation, sector), shown as the
 * 3D surface colour: critical (fault / outage / overload), warning (anomaly / stress), nominal,
 * and two no-telemetry tones (legacy meters, unconnected). Rolled up from the leaves by
 * `rollUpTierStatus` in src/lib/tierStatus.ts; always simulated in the demo.
 */
export const TIER_STATUSES = ['critical', 'warning', 'nominal', 'legacy', 'unconnected'] as const;
export type TierStatus = (typeof TIER_STATUSES)[number];

export const BUILDING_KINDS = ['residential_tower', 'residential_block', 'townhouse', 'villa', 'commercial', 'farmhouse', 'oasis_house', 'workshop'] as const;
export type BuildingKind = (typeof BUILDING_KINDS)[number];

export type TransmissionKv = 400 | 225 | 150 | 90;
export type DistributionKv = 30 | 15 | 10;
export type SimulatedOnly = Extract<Provenance, 'simulated'>;

export interface TierCounts {
  readonly delegations: number;
  readonly sectors: number;
  readonly buildings: number;
}

/** Illustrative position of a child inside its parent's polygon (a backend may send real geometry instead). */
export interface PolarAnchor {
  /** Degrees clockwise from north, seen from the parent's visual centre. */
  readonly angleDeg: number;
  /** 0 = parent centre, 1 = parent boundary. */
  readonly reach: number;
}

/** Number of child territories (or sectors) per operational status. */
export type TierStatusCounts = Readonly<Record<TierStatus, number>>;

/**
 * Aggregates a territory exposes for its hover card and the national strip. Every field is a plain
 * sum a backend can provide: load and PV export, producing sites, active incidents, transformer
 * rated capacity and utilisation, and buildings per connectivity class (always simulated here).
 */
export interface TierMetrics {
  readonly loadMw: number;
  /** Solar PV export of smart-metered producers (MW). */
  readonly pvMw: number;
  /** Producing sites (smart-metered buildings with PV). */
  readonly pvSites: number;
  /** Buildings currently in a fault, outage, anomaly or investigation state. */
  readonly activeIncidents: number;
  /** Rated capacity of the MT/BT posts serving connected sectors (MVA). */
  readonly ratedMva: number;
  /** Aggregate load over rated capacity of the connected posts (%). */
  readonly utilizationPct: number;
  readonly buildingsByConnectivity: Readonly<Record<ConnectivityStatus, number>>;
}

export interface DispatchRegionSummary {
  readonly id: DispatchRegionId;
  readonly metrics: TierMetrics;
  /** Snapshot region ids (`rg_*`) of the member governorates. */
  readonly governorateIds: readonly NodeId[];
  readonly counts: TierCounts;
  /** Simulated aggregate load of the region's street views (MW). */
  readonly loadMw: number;
  /** Rolled-up operational status of the member governorates (simulated). */
  readonly status: TierStatus;
  /** Rolled-up status of each member governorate, keyed by its `rg_*` id (simulated). */
  readonly governorateStatus: Readonly<Record<NodeId, TierStatus>>;
}

export interface TransmissionLink {
  readonly id: string;
  readonly fromGovernorateId: NodeId;
  readonly toGovernorateId: NodeId;
  readonly voltageKv: TransmissionKv;
}

export interface CrossBorderTie {
  readonly id: string;
  readonly neighbour: 'algeria' | 'libya';
  readonly governorateId: NodeId;
  readonly voltageKv: TransmissionKv;
  /** Compass bearing from the governorate towards the border crossing (illustrative). */
  readonly bearingDeg: number;
}

export interface NationalOverview {
  readonly dispatchRegions: readonly DispatchRegionSummary[];
  readonly transmission: readonly TransmissionLink[];
  readonly crossBorder: readonly CrossBorderTie[];
  readonly counts: TierCounts;
  readonly metrics: TierMetrics;
  readonly provenance: SimulatedOnly;
}

export interface PosteSource {
  readonly id: string;
  readonly name: string;
  readonly htbKv: TransmissionKv;
  readonly htaKv: DistributionKv;
}

export interface GovernorateTierSummary {
  readonly governorateId: NodeId;
  readonly iso: string;
  readonly name: string;
  readonly archetype: GovernorateArchetype;
  readonly dispatchRegionId: DispatchRegionId;
  readonly counts: TierCounts;
  readonly posteSource: PosteSource;
  /** Simulated aggregate load of the governorate's street views (MW). */
  readonly loadMw: number;
  /** Rolled-up operational status of the delegations (simulated). */
  readonly status: TierStatus;
  /** Delegations per status. */
  readonly childStatus: TierStatusCounts;
  readonly metrics: TierMetrics;
}

export interface RegionDetail {
  readonly id: DispatchRegionId;
  readonly governorates: readonly GovernorateTierSummary[];
  readonly posteSources: readonly PosteSource[];
  readonly provenance: SimulatedOnly;
}

export interface DelegationTierSummary {
  readonly id: NodeId;
  readonly name: string;
  readonly governorateId: NodeId;
  readonly connectivity: ConnectivityStatus;
  readonly sectorCount: number;
  readonly buildingCount: number;
  readonly loadKw: number | null;
  /** Rolled-up operational status of the sectors (simulated). */
  readonly status: TierStatus;
  /** Sectors per status. */
  readonly childStatus: TierStatusCounts;
  readonly metrics: TierMetrics;
  /** Approximate real centre when the catalogue has one. */
  readonly hub?: NodeGeo;
  readonly anchor: PolarAnchor;
}

export interface GovernorateDetail {
  readonly governorate: GovernorateTierSummary;
  readonly delegations: readonly DelegationTierSummary[];
  readonly provenance: SimulatedOnly;
}

export interface PosteMtBt {
  readonly id: string;
  readonly name: string;
  readonly ratingKva: number;
  readonly primaryKv: DistributionKv;
  readonly loadPct: number;
}

export interface SectorSummary {
  readonly id: NodeId;
  readonly name: string;
  readonly delegationId: NodeId;
  readonly connectivity: ConnectivityStatus;
  readonly buildingCount: number;
  readonly transformer: PosteMtBt;
  readonly loadKw: number | null;
  readonly pvExportKw: number;
  readonly activeFaults: number;
  /** Operational status from the buildings' states and the transformer load (simulated). */
  readonly status: TierStatus;
  readonly anchor: PolarAnchor;
}

export interface DelegationDetail {
  readonly delegation: DelegationTierSummary;
  readonly archetype: GovernorateArchetype;
  readonly posteSource: PosteSource;
  readonly sectors: readonly SectorSummary[];
  readonly provenance: SimulatedOnly;
}

export interface StreetSegment {
  readonly id: string;
  /** Local metres east / north of the street patch centre. */
  readonly fromM: readonly [number, number];
  readonly toM: readonly [number, number];
  readonly widthM: number;
}

export interface StreetLot {
  readonly id: string;
  readonly eastM: number;
  readonly northM: number;
  readonly widthM: number;
  readonly depthM: number;
  /** Degrees; the lot faces its street. */
  readonly rotationDeg: number;
  readonly buildingId: string | null;
  /** Nearest point on the street (service-drop origin). */
  readonly dropFromM: readonly [number, number];
}

export interface StreetBuilding {
  readonly id: string;
  readonly name: string;
  readonly lotId: string;
  readonly kind: BuildingKind;
  readonly floors: number;
  readonly connectivity: ConnectivityStatus;
  readonly pvKwp: number | null;
  /** `null` when there is no meter (legacy / unconnected). */
  readonly loadKw: number | null;
  readonly state: NodeState;
}

export interface SectorStreetView {
  readonly sector: SectorSummary;
  readonly archetype: GovernorateArchetype;
  /** Local metres east / north of the MT/BT post at the sector entry (the patch origin is the layout centre). */
  readonly posteM: readonly [number, number];
  readonly streets: readonly StreetSegment[];
  readonly lots: readonly StreetLot[];
  readonly buildings: readonly StreetBuilding[];
  readonly provenance: SimulatedOnly;
}

/**
 * Where a monitored home (snapshot `house_*`) sits on the five-level ladder: the illustrative
 * street-view building that stands in for its meter point. Used by incident deep links.
 */
export interface MeterPointLocation {
  readonly houseId: NodeId;
  readonly dispatchRegionId: DispatchRegionId;
  readonly governorateId: NodeId;
  readonly delegationId: NodeId;
  readonly sectorId: NodeId;
  readonly buildingId: NodeId;
  readonly provenance: SimulatedOnly;
}
