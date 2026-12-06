/**
 * Data access contract.
 * ---------------------------------------------------------------------------
 * UI components never import an adapter directly: they call `getDataService()`
 * (usually through `useDataQuery`) and receive View Models from src/types.
 * Swapping the mock for the FastAPI adapter is a one-line change in main.tsx.
 *
 * `actor` arguments identify the demo user performing a write. A production
 * adapter resolves the actor from its auth session and may ignore the value.
 */
import type {
  AgentPipelineRun,
  DispatchRegionId,
  AreaAggregate,
  AuditLogEntry,
  AuditLogFilter,
  CapacityRange,
  CapacitySeries,
  ClientKpis,
  ClientRequest,
  ConsumptionSeries,
  ConsumptionView,
  CsvValidationReport,
  DelegationDetail,
  DemoUser,
  DemoUserId,
  FaultScenario,
  FaultScenarioId,
  GovernorateDetail,
  GridSnapshot,
  HouseId,
  ImportedDataset,
  Incident,
  IncidentFilter,
  IncidentId,
  MonthlyEnergyReport,
  NationalOverview,
  NewClientRequestInput,
  NodeId,
  NodeSearchResult,
  RegionDetail,
  RegionalStatus,
  RequestUpdateInput,
  SectorStreetView,
  MeterPointLocation,
  ServiceHealth,
  SolarAdvisorEstimate,
  SolarAdvisorInput,
  SupervisorDecisionInput,
  TriggeredScenario,
} from '@/types';

export type DataServiceErrorCode =
  | 'not_implemented'
  | 'not_found'
  | 'validation_failed'
  | 'invalid_transition'
  | 'unavailable';

export class DataServiceError extends Error {
  readonly code: DataServiceErrorCode;

  constructor(code: DataServiceErrorCode, message: string) {
    super(message);
    this.name = 'DataServiceError';
    this.code = code;
  }
}

export function isDataServiceError(value: unknown): value is DataServiceError {
  return value instanceof DataServiceError;
}

export interface ClientRequestFilter {
  readonly clientUserId?: DemoUserId;
}

export interface IDataService {
  /** Diagnostic only — components must not branch on it. */
  readonly kind: 'mock' | 'api';

  /** Notifies when any server-side data changed (mutations, pushes, other tabs). */
  subscribe(listener: () => void): () => void;

  /* Identity (demo) */
  listDemoUsers(): Promise<readonly DemoUser[]>;

  /* Grid */
  getGridSnapshot(): Promise<GridSnapshot>;
  searchNodes(query: string, limit: number): Promise<readonly NodeSearchResult[]>;
  getAreaAggregate(nodeId: NodeId): Promise<AreaAggregate>;
  getCapacitySeries(scopeNodeId: NodeId, range: CapacityRange): Promise<CapacitySeries>;

  /* Grid map tiers (national → dispatch region → governorate → delegation → sector street view). Lazy, one tier per call. */
  getNationalOverview(): Promise<NationalOverview>;
  getRegionDetail(regionId: DispatchRegionId): Promise<RegionDetail>;
  getGovernorateDetail(governorateId: NodeId): Promise<GovernorateDetail>;
  getDelegationDetail(delegationId: NodeId): Promise<DelegationDetail>;
  getSectorStreetView(sectorId: NodeId): Promise<SectorStreetView>;
  /** Resolves a monitored home to its place on the ladder (incident deep links into the street view). */
  locateMeterPoint(houseId: NodeId): Promise<MeterPointLocation>;

  /* Client portal */
  getRegionalStatus(regionId: NodeId): Promise<RegionalStatus>;
  getClientKpis(houseId: HouseId): Promise<ClientKpis>;
  getConsumptionSeries(houseId: HouseId, view: ConsumptionView): Promise<ConsumptionSeries>;
  estimateSolar(houseId: HouseId, input: SolarAdvisorInput): Promise<SolarAdvisorEstimate>;
  getMonthlyEnergyReport(houseId: HouseId): Promise<MonthlyEnergyReport>;

  /* Client requests */
  listClientRequests(filter: ClientRequestFilter): Promise<readonly ClientRequest[]>;
  submitClientRequest(actor: DemoUserId, input: NewClientRequestInput): Promise<ClientRequest>;
  updateClientRequest(actor: DemoUserId, input: RequestUpdateInput): Promise<ClientRequest>;

  /* Incidents */
  listIncidents(filter: IncidentFilter): Promise<readonly Incident[]>;
  getIncident(id: IncidentId): Promise<Incident>;
  decideIncident(actor: DemoUserId, input: SupervisorDecisionInput): Promise<Incident>;

  /* Admin */
  getAgentPipelineRun(incidentId: IncidentId): Promise<AgentPipelineRun>;
  listServiceHealth(): Promise<readonly ServiceHealth[]>;
  listAuditLogs(filter: AuditLogFilter): Promise<readonly AuditLogEntry[]>;

  /* Test / Simulation */
  getCsvTemplate(): Promise<string>;
  validateCsv(fileName: string, fileSizeBytes: number, content: string): Promise<CsvValidationReport>;
  importCsv(actor: DemoUserId, report: CsvValidationReport): Promise<ImportedDataset>;
  listImportedDatasets(): Promise<readonly ImportedDataset[]>;
  listFaultScenarios(): Promise<readonly FaultScenario[]>;
  triggerFaultScenario(actor: DemoUserId, scenarioId: FaultScenarioId): Promise<TriggeredScenario>;
  listTriggeredScenarios(): Promise<readonly TriggeredScenario[]>;
  resetDemoData(actor: DemoUserId): Promise<void>;
}

/* ------------------------------------------------------------------------- */
/* Registry                                                                  */
/* ------------------------------------------------------------------------- */

let activeService: IDataService | null = null;

export function registerDataService(service: IDataService): void {
  activeService = service;
}

export function getDataService(): IDataService {
  if (activeService === null) {
    throw new DataServiceError('unavailable', 'No data service registered. Call registerDataService() in main.tsx.');
  }
  return activeService;
}
