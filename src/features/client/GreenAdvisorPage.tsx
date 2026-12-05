import { useId, useState, type ChangeEvent } from 'react';
import { BatteryCharging, GraduationCap, Leaf, Sun, Zap } from 'lucide-react';
import type { SolarAdvisorInput, SolarCapacityKwp } from '@/types';
import { BATTERY_SIZE_RANGE_KWH, SOLAR_CAPACITY_OPTIONS_KWP } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { ProvenanceBadge } from '@/components/ui/Badges';
import { Card, KpiTile, PageHeader } from '@/components/ui/Card';
import { EmptyState, InlineAlert, LoadingBlock } from '@/components/ui/Feedback';
import { Segmented, Switch } from '@/components/ui/Form';

export function GreenAdvisorPage({ user }: PageProps) {
  const { t, fmt } = useT();
  const sliderId = useId();
  const [input, setInput] = useState<SolarAdvisorInput>({ capacityKwp: 5, batteryEnabled: false, batteryKwh: 10 });
  const houseId = user.houseId ?? '';
  const estimate = useDataQuery(
    `solar:${houseId}:${input.capacityKwp.toString()}:${String(input.batteryEnabled)}:${input.batteryKwh.toString()}`,
    (s) => s.estimateSolar(houseId, input),
    { enabled: user.houseId !== null },
  );

  if (user.houseId === null) return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;

  const result = estimate.data;

  return (
    <div>
      <PageHeader title={t('advisor.title')} description={t('advisor.description')} />
      <InlineAlert tone="estimated" icon={GraduationCap} className="mb-5">
        <strong className="font-semibold">{t('advisor.disclaimerTitle')}</strong> {t('advisor.disclaimerBody')}
      </InlineAlert>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-2" title={t('advisor.controlsTitle')} icon={Sun}>
          <div className="space-y-6">
            <div>
              <p id={`${sliderId}-capacity`} className="mb-2 text-sm font-medium text-ink">
                {t('advisor.capacity')}
              </p>
              <Segmented
                ariaLabel={t('advisor.capacity')}
                value={input.capacityKwp.toString()}
                onChange={(value) => {
                  const capacity = SOLAR_CAPACITY_OPTIONS_KWP.find((option) => option.toString() === value);
                  if (capacity !== undefined) setInput((previous) => ({ ...previous, capacityKwp: capacity as SolarCapacityKwp }));
                }}
                options={SOLAR_CAPACITY_OPTIONS_KWP.map((option) => ({
                  value: option.toString(),
                  label: t('unit.kwpValue', { value: option }),
                }))}
              />
              <p className="mt-2 text-xs text-ink-muted">{t('advisor.capacityHint')}</p>
            </div>

            <Switch
              checked={input.batteryEnabled}
              onChange={(checked) => setInput((previous) => ({ ...previous, batteryEnabled: checked }))}
              label={t('advisor.battery')}
              description={t('advisor.batteryHint')}
            />

            <div className={input.batteryEnabled ? '' : 'opacity-50'}>
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor={sliderId} className="text-sm font-medium text-ink">
                  {t('advisor.batterySize')}
                </label>
                <output htmlFor={sliderId} className="text-sm font-semibold tabular-nums text-primary">
                  {t('unit.kwhValue', { value: input.batteryKwh })}
                </output>
              </div>
              <input
                id={sliderId}
                type="range"
                min={BATTERY_SIZE_RANGE_KWH.min}
                max={BATTERY_SIZE_RANGE_KWH.max}
                step={BATTERY_SIZE_RANGE_KWH.step}
                value={input.batteryKwh}
                disabled={!input.batteryEnabled}
                aria-valuetext={t('unit.kwhValue', { value: input.batteryKwh })}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setInput((previous) => ({ ...previous, batteryKwh: Number(event.target.value) }))
                }
                className="h-11 w-full cursor-pointer disabled:cursor-not-allowed"
              />
              <div className="flex justify-between text-xs text-ink-subtle">
                <span>{t('unit.kwhValue', { value: BATTERY_SIZE_RANGE_KWH.min })}</span>
                <span>{t('unit.kwhValue', { value: BATTERY_SIZE_RANGE_KWH.max })}</span>
              </div>
            </div>
          </div>
        </Card>

        <div className="space-y-5 lg:col-span-3">
          {result === undefined ? (
            <Card>
              <LoadingBlock lines={5} />
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-live="polite">
                <KpiTile
                  label={t('advisor.annualProduction')}
                  icon={Zap}
                  value={fmt.number(result.annualProductionKwh, 0)}
                  unit={t('unit.kwhPerYear')}
                  emptyLabel={t('common.noData')}
                  badge={<ProvenanceBadge provenance={result.provenance} />}
                />
                <KpiTile
                  label={t('advisor.selfConsumption')}
                  icon={BatteryCharging}
                  value={fmt.percent(result.selfConsumptionPct, 0)}
                  emptyLabel={t('common.noData')}
                  badge={<ProvenanceBadge provenance={result.provenance} />}
                />
                <KpiTile
                  label={t('advisor.co2Avoided')}
                  icon={Leaf}
                  value={fmt.number(result.co2AvoidedKgPerYear, 0)}
                  unit={t('unit.kgPerYear')}
                  emptyLabel={t('common.noData')}
                  badge={<ProvenanceBadge provenance={result.provenance} />}
                />
              </div>
              <Card title={t('advisor.whatThisMeans')}>
                <div className="space-y-4 text-sm leading-relaxed text-ink">
                  <div>
                    <div className="mb-1.5 flex justify-between text-xs font-medium text-ink-muted">
                      <span>{t('advisor.usedAtHome')}</span>
                      <span>{t('advisor.exported')}</span>
                    </div>
                    <div
                      className="flex h-3 overflow-hidden rounded-full bg-surface-sunken"
                      role="img"
                      aria-label={t('advisor.splitAria', {
                        home: fmt.percent(result.selfConsumptionPct, 0),
                        grid: fmt.percent(100 - result.selfConsumptionPct, 0),
                      })}
                    >
                      <span className="h-full bg-brand-forest" style={{ width: `${result.selfConsumptionPct.toString()}%` }} />
                      <span className="h-full bg-brand-mint" style={{ width: `${(100 - result.selfConsumptionPct).toString()}%` }} />
                    </div>
                    <div className="mt-1 flex justify-between text-xs tabular-nums text-ink-muted">
                      <span>{fmt.percent(result.selfConsumptionPct, 0)}</span>
                      <span>{fmt.percent(100 - result.selfConsumptionPct, 0)}</span>
                    </div>
                  </div>
                  <p>
                    {t('advisor.explanation', {
                      production: fmt.number(result.annualProductionKwh, 0),
                      consumption: result.basisAnnualConsumptionKwh === null ? '—' : fmt.number(result.basisAnnualConsumptionKwh, 0),
                    })}
                  </p>
                  {result.input.batteryEnabled && <p>{t('advisor.batteryEffect', { size: result.input.batteryKwh })}</p>}
                </div>
              </Card>
              <Card title={t('advisor.assumptionsTitle')}>
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-muted marker:text-ink-subtle">
                  <li>{t('advisor.assumptionYield')}</li>
                  <li>{t('advisor.assumptionProfile')}</li>
                  <li>{t('advisor.assumptionEmission')}</li>
                  <li>{t('advisor.assumptionNoFinance')}</li>
                </ul>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
