import { beforeEach, describe, expect, it } from 'vitest';
import { createMockAdapter } from '@/services/mockAdapter';
import type { IDataService } from '@/services/dataService';
import { useDemoStore } from '@/store/useDemoStore';
import type { SolarAdvisorInput } from '@/types';
import { PROSOL_ECONOMIQUE_ELIGIBILITY, PROSOL_ECONOMIQUE_STEG_FEES_DT_TTC, RESIDENTIAL_BT_BANDS, STEG_OPEN_ITEMS } from '@/services/mock/stegTariff';
import * as tariff from '@/services/mock/stegTariff';

let service: IDataService;
const HOUSE = 'house_01';
const base: SolarAdvisorInput = { panelCount: 8, panelWattage: 450, orientation: 'south', batteryEnabled: false, batteryKwh: 0 };

beforeEach(() => {
  service = createMockAdapter();
  useDemoStore.getState().resetData();
});

describe('solar estimate', () => {
  it('zero panels produce nothing and import everything', async () => {
    const e = await service.estimateSolar(HOUSE, { ...base, panelCount: 0 });
    expect(e.capacityKwp).toBe(0);
    expect(e.annualProductionKwh).toBe(0);
    expect(e.exportKwh).toBe(0);
    expect(e.directSelfUseKwh).toBe(0);
    expect(e.gridImportKwh).toBeCloseTo(e.basisAnnualConsumptionKwh, 0);
  });

  it('standard PV: capacity = count × wattage, and energy balances', async () => {
    const e = await service.estimateSolar(HOUSE, base);
    expect(e.capacityKwp).toBeCloseTo(3.6, 1);
    expect(e.annualProductionKwh).toBeGreaterThan(0);
    expect(e.directSelfUseKwh + e.batteryToHomeKwh + e.exportKwh).toBeCloseTo(e.annualProductionKwh, 0);
    expect(e.provenance).toBe('estimated');
  });

  it('a battery raises self-consumption and cuts export', async () => {
    const without = await service.estimateSolar(HOUSE, base);
    const withBattery = await service.estimateSolar(HOUSE, { ...base, batteryEnabled: true, batteryKwh: 10 });
    expect(withBattery.batteryToHomeKwh).toBeGreaterThan(0);
    expect(withBattery.exportKwh).toBeLessThan(without.exportKwh);
    expect(withBattery.selfConsumptionPct).toBeGreaterThanOrEqual(without.selfConsumptionPct);
    expect(withBattery.gridImportKwh).toBeLessThan(without.gridImportKwh);
  });
});

describe('STEG tariff constants', () => {
  it('every sourced constant has an official STEG source and an as-of date', () => {
    const sourced = (Object.values(tariff) as unknown[]).filter((v): v is { source: string; asOf: string } => typeof v === 'object' && v !== null && 'source' in v);
    expect(sourced.length).toBeGreaterThanOrEqual(7);
    for (const entry of sourced) {
      expect(entry.source).toMatch(/^https:\/\/www\.steg\.com\.tn\//);
      expect(entry.asOf).toMatch(/^\d{4}-\d{2}(-\d{2})?$/);
    }
  });

  it('residential bands are contiguous and increasing in price', () => {
    const bands = RESIDENTIAL_BT_BANDS.value;
    bands.forEach((band, i) => {
      const prev = bands[i - 1];
      if (prev !== undefined) {
        expect(band.fromKwh).toBe((prev.toKwh ?? 0) + 1);
        expect(band.millimesPerKwh).toBeGreaterThan(prev.millimesPerKwh);
      }
    });
    expect(bands[bands.length - 1]?.toKwh).toBeNull();
  });

  it('PROSOL Économique categories follow the manual and the unverified items stay listed', () => {
    const e = PROSOL_ECONOMIQUE_ELIGIBILITY.value;
    expect(e.category1.upToWc).toBe(e.category2.overWc);
    expect(PROSOL_ECONOMIQUE_STEG_FEES_DT_TTC.value).toBeCloseTo(40 + 7.6 + 50 + 9.5, 1);
    expect(STEG_OPEN_ITEMS.length).toBeGreaterThan(0);
  });
});
