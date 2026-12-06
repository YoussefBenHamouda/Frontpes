import { beforeEach, describe, expect, it } from 'vitest';
import { createMockAdapter } from '@/services/mockAdapter';
import { isDataServiceError, type IDataService } from '@/services/dataService';
import { useDemoStore } from '@/store/useDemoStore';
import { COUNTRY_ID } from '@/services/mock/topology';
import { countActiveIncidents } from '@/lib/incidents';
import { effectiveProvenance } from '@/lib/provenance';
import { registerDataService } from '@/services/dataService';
import { DISPATCH_REGION_IDS } from '@/types';

const SUPERVISOR = 'user_supervisor_amine' as const;
let service: IDataService;

beforeEach(() => {
  service = createMockAdapter();
  registerDataService(service);
  useDemoStore.getState().resetData();
});

async function counts() {
  const all = await service.listIncidents({});
  const active = await service.listIncidents({ statuses: ['awaiting_decision', 'approved', 'dispatched'] });
  const overview = await service.getNationalOverview();
  const aggregate = await service.getAreaAggregate(COUNTRY_ID);
  const regions = await Promise.all(DISPATCH_REGION_IDS.map((id) => service.getRegionDetail(id)));
  const governorates = regions.flatMap((r) => r.governorates);
  return {
    queue: countActiveIncidents(all),
    filtered: active.length,
    map: overview.metrics.activeIncidents,
    zoneSum: overview.dispatchRegions.reduce((sum, r) => sum + r.metrics.activeIncidents, 0),
    governorateSum: governorates.reduce((sum, g) => sum + g.metrics.activeIncidents, 0),
    list: aggregate.openIncidents,
  };
}

describe('single source of truth for incidents', () => {
  it('shows the same national active count everywhere with a fresh store', async () => {
    const c = await counts();
    expect(c.queue).toBeGreaterThan(0);
    expect(new Set(Object.values(c))).toEqual(new Set([c.queue]));
  });

  it('keeps every view in step after dispatch and resolve', async () => {
    const before = await counts();
    const awaiting = (await service.listIncidents({ statuses: ['awaiting_decision'] }))[0];
    expect(awaiting).toBeDefined();
    if (awaiting === undefined) return;

    await service.decideIncident(SUPERVISOR, { incidentId: awaiting.id, kind: 'dispatch_inspection', comment: null });
    const dispatched = await counts();
    expect(dispatched.queue).toBe(before.queue); // dispatched is still active
    expect(new Set(Object.values(dispatched))).toEqual(new Set([dispatched.queue]));

    await service.decideIncident(SUPERVISOR, { incidentId: awaiting.id, kind: 'resolve', comment: 'done' });
    const resolved = await counts();
    expect(resolved.queue).toBe(before.queue - 1);
    expect(new Set(Object.values(resolved))).toEqual(new Set([resolved.queue]));
  });
});

describe('incident lifecycle', () => {
  it('walks awaiting → approved → dispatched → resolved', async () => {
    const target = (await service.listIncidents({ statuses: ['awaiting_decision'] }))[0];
    if (target === undefined) throw new Error('baseline has no awaiting incident');
    expect((await service.decideIncident(SUPERVISOR, { incidentId: target.id, kind: 'approve', comment: null })).status).toBe('approved');
    expect((await service.decideIncident(SUPERVISOR, { incidentId: target.id, kind: 'dispatch_inspection', comment: null })).status).toBe('dispatched');
    expect((await service.decideIncident(SUPERVISOR, { incidentId: target.id, kind: 'resolve', comment: null })).status).toBe('resolved');
  });

  it('refuses a transition that is not allowed', async () => {
    const target = (await service.listIncidents({ statuses: ['awaiting_decision'] }))[0];
    if (target === undefined) throw new Error('baseline has no awaiting incident');
    await expect(service.decideIncident(SUPERVISOR, { incidentId: target.id, kind: 'resolve', comment: null })).rejects.toSatisfy(
      (e: unknown) => isDataServiceError(e) && e.code === 'invalid_transition',
    );
  });

  it('refuses a rejection without a note', async () => {
    const target = (await service.listIncidents({ statuses: ['awaiting_decision'] }))[0];
    if (target === undefined) throw new Error('baseline has no awaiting incident');
    for (const comment of ['', '   ']) {
      await expect(
        service.decideIncident(SUPERVISOR, { incidentId: target.id, kind: 'reject_override', comment, flagAiPriority: false }),
      ).rejects.toSatisfy((e: unknown) => isDataServiceError(e) && e.code === 'validation_failed');
    }
    expect((await service.getIncident(target.id)).status).toBe('awaiting_decision');
    const rejected = await service.decideIncident(SUPERVISOR, { incidentId: target.id, kind: 'reject_override', comment: 'False alarm', flagAiPriority: true });
    expect(rejected.status).toBe('rejected');
  });
});

describe('honest provenance', () => {
  it('never labels mock data as Measured', () => {
    expect(service.kind).toBe('mock');
    expect(effectiveProvenance('measured')).toBe('simulated');
    expect(effectiveProvenance('estimated')).toBe('estimated');
  });
});
