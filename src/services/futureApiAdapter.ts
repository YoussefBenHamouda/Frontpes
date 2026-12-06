/**
 * Placeholder adapter for the future Python/FastAPI backend.
 * ---------------------------------------------------------------------------
 * Intentionally implements no endpoints: the backend contract has not been
 * defined, and inventing routes or schemas here would create a false spec.
 * Every method rejects with `DataServiceError('not_implemented')`, which the
 * UI renders as a clean error state.
 *
 * To connect a backend: implement each method by calling the agreed endpoint
 * and mapping its payload into the View Models in src/types, then register
 * this adapter in main.tsx (VITE_DATA_SOURCE=api).
 */
import { DataServiceError, type IDataService } from './dataService';

export interface FutureApiAdapterConfig {
  /** Base URL of the FastAPI service, e.g. from VITE_API_BASE_URL. */
  readonly baseUrl: string;
}

function notImplemented(method: string, baseUrl: string): Promise<never> {
  return Promise.reject(
    new DataServiceError('not_implemented', `FutureApiAdapter.${method} is not implemented (base URL: ${baseUrl}).`),
  );
}

export function createFutureApiAdapter(config: FutureApiAdapterConfig): IDataService {
  const fail = (method: string): Promise<never> => notImplemented(method, config.baseUrl);

  return {
    kind: 'api',
    subscribe: () => () => undefined,
    listDemoUsers: () => fail('listDemoUsers'),
    getGridSnapshot: () => fail('getGridSnapshot'),
    searchNodes: () => fail('searchNodes'),
    getAreaAggregate: () => fail('getAreaAggregate'),
    getCapacitySeries: () => fail('getCapacitySeries'),
    getNationalOverview: () => fail('getNationalOverview'),
    getRegionDetail: () => fail('getRegionDetail'),
    getGovernorateDetail: () => fail('getGovernorateDetail'),
    getDelegationDetail: () => fail('getDelegationDetail'),
    getSectorStreetView: () => fail('getSectorStreetView'),
    locateMeterPoint: () => fail('locateMeterPoint'),
    getRegionalStatus: () => fail('getRegionalStatus'),
    getClientKpis: () => fail('getClientKpis'),
    getConsumptionSeries: () => fail('getConsumptionSeries'),
    estimateSolar: () => fail('estimateSolar'),
    getMonthlyEnergyReport: () => fail('getMonthlyEnergyReport'),
    listClientRequests: () => fail('listClientRequests'),
    submitClientRequest: () => fail('submitClientRequest'),
    updateClientRequest: () => fail('updateClientRequest'),
    listIncidents: () => fail('listIncidents'),
    getIncident: () => fail('getIncident'),
    decideIncident: () => fail('decideIncident'),
    getAgentPipelineRun: () => fail('getAgentPipelineRun'),
    listServiceHealth: () => fail('listServiceHealth'),
    listAuditLogs: () => fail('listAuditLogs'),
    getCsvTemplate: () => fail('getCsvTemplate'),
    validateCsv: () => fail('validateCsv'),
    importCsv: () => fail('importCsv'),
    listImportedDatasets: () => fail('listImportedDatasets'),
    listFaultScenarios: () => fail('listFaultScenarios'),
    triggerFaultScenario: () => fail('triggerFaultScenario'),
    listTriggeredScenarios: () => fail('listTriggeredScenarios'),
    resetDemoData: () => fail('resetDemoData'),
  };
}
