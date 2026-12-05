import { useId, useState, type ChangeEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BatteryCharging, Check, GraduationCap, Leaf, MousePointerClick, Pause, Play, RotateCcw, Sun } from 'lucide-react';
import type { SolarAdvisorEstimate, SolarAdvisorInput, SolarCapacityKwp } from '@/types';
import { BATTERY_SIZE_RANGE_KWH, SOLAR_CAPACITY_OPTIONS_KWP } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { ProvenanceBadge, ToneBadge } from '@/components/ui/Badges';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState, InlineAlert, LoadingBlock } from '@/components/ui/Feedback';
import { Segmented, Switch } from '@/components/ui/Form';
import { HOUSE_COMPONENTS, IsoHouse, panelCount, type FlowWeights, type HouseComponent, type HouseFlow } from './house/IsoHouse';

type Scene = 'midday' | 'evening';
type Step = 0 | 1 | 2;

/** Annual energy balance derived from two estimates of the same model (battery on / off). */
interface Balance {
  readonly production: number;
  readonly demand: number | null;
  readonly selfUsed: number;
  readonly direct: number;
  readonly battery: number;
  readonly exported: number;
  readonly imported: number | null;
  readonly coveragePct: number | null;
  readonly co2: number;
}

function balanceOf(estimate: SolarAdvisorEstimate, withoutBattery: SolarAdvisorEstimate | undefined): Balance {
  const production = estimate.annualProductionKwh;
  const selfUsed = (production * estimate.selfConsumptionPct) / 100;
  const direct = withoutBattery === undefined ? selfUsed : (withoutBattery.annualProductionKwh * withoutBattery.selfConsumptionPct) / 100;
  const battery = Math.max(0, selfUsed - direct);
  const demand = estimate.basisAnnualConsumptionKwh;
  return {
    production,
    demand,
    selfUsed,
    direct: Math.min(direct, selfUsed),
    battery,
    exported: Math.max(0, production - selfUsed),
    imported: demand === null ? null : Math.max(0, demand - selfUsed),
    coveragePct: demand === null || demand === 0 ? null : Math.min(100, (selfUsed / demand) * 100),
    co2: estimate.co2AvoidedKgPerYear,
  };
}

function flowWeights(balance: Balance, scene: Scene, battery: boolean): FlowWeights {
  const scale = (value: number, total: number) => (total <= 0 ? 0 : Math.max(0.18, value / total));
  if (scene === 'midday') {
    return {
      solarToHome: scale(balance.direct, balance.production),
      solarToBattery: battery ? scale(balance.battery, balance.production) : 0,
      solarToGrid: balance.exported > 0 ? scale(balance.exported, balance.production) : 0,
    };
  }
  const demand = balance.demand ?? balance.selfUsed;
  return {
    batteryToHome: battery ? scale(balance.battery, demand) : 0,
    gridToHome: balance.imported === null || balance.imported <= 0 ? 0 : scale(balance.imported, demand),
  };
}

const FLOW_LABEL: Readonly<Record<HouseFlow, 'advisor.flow.solarToHome' | 'advisor.flow.solarToBattery' | 'advisor.flow.solarToGrid' | 'advisor.flow.batteryToHome' | 'advisor.flow.gridToHome'>> = {
  solarToHome: 'advisor.flow.solarToHome',
  solarToBattery: 'advisor.flow.solarToBattery',
  solarToGrid: 'advisor.flow.solarToGrid',
  batteryToHome: 'advisor.flow.batteryToHome',
  gridToHome: 'advisor.flow.gridToHome',
};

function flowValue(flow: HouseFlow, balance: Balance): number | null {
  switch (flow) {
    case 'solarToHome':
      return balance.direct;
    case 'solarToBattery':
    case 'batteryToHome':
      return balance.battery;
    case 'solarToGrid':
      return balance.exported;
    case 'gridToHome':
      return balance.imported;
  }
}

function FlowSwatch({ flow }: { readonly flow: HouseFlow }) {
  return <span aria-hidden="true" data-flow={flow} className="flow-swatch" />;
}

/* ----------------------------------------------------------------- Controls */
function CapacityChoice({ value, onChange, large }: { readonly value: SolarCapacityKwp | null; readonly onChange: (value: SolarCapacityKwp) => void; readonly large: boolean }) {
  const { t } = useT();
  if (!large) {
    return (
      <Segmented
        ariaLabel={t('advisor.capacity')}
        value={(value ?? 5).toString()}
        onChange={(next) => {
          const capacity = SOLAR_CAPACITY_OPTIONS_KWP.find((option) => option.toString() === next);
          if (capacity !== undefined) onChange(capacity);
        }}
        options={SOLAR_CAPACITY_OPTIONS_KWP.map((option) => ({ value: option.toString(), label: t('unit.kwpValue', { value: option }) }))}
        className="w-full [&>button]:flex-1"
      />
    );
  }
  return (
    <div role="radiogroup" aria-label={t('advisor.capacity')} className="grid grid-cols-3 gap-2.5">
      {SOLAR_CAPACITY_OPTIONS_KWP.map((option) => {
        const selected = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option)}
            className={cn(
              'lift flex min-h-28 flex-col items-start justify-between rounded-xl border bg-surface p-3.5 text-left focus-ring',
              selected ? 'border-primary shadow-raised ring-2 ring-primary-soft' : 'border-line',
            )}
          >
            <span className="flex w-full items-center justify-between">
              <Sun aria-hidden="true" className={cn('size-4', selected ? 'text-primary' : 'text-ink-subtle')} strokeWidth={1.75} />
              {selected && <Check aria-hidden="true" className="size-4 text-primary" />}
            </span>
            <span>
              <span className="numeric block text-xl font-semibold tracking-[-0.02em] text-ink">{t('unit.kwpValue', { value: option })}</span>
              <span className="numeric mt-0.5 block text-xs text-ink-muted">{t('advisor.panelsAndRoof', { panels: panelCount(option), area: Math.round(option * 5.5) })}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function BatteryControls({ enabled, size, onEnabled, onSize }: { readonly enabled: boolean; readonly size: number; readonly onEnabled: (value: boolean) => void; readonly onSize: (value: number) => void }) {
  const { t } = useT();
  const sliderId = useId();
  return (
    <div className="space-y-4">
      <Switch checked={enabled} onChange={onEnabled} label={t('advisor.battery')} description={t('advisor.batteryHint')} />
      <div className={cn('transition-opacity', enabled ? '' : 'opacity-45')}>
        <div className="mb-1 flex items-center justify-between">
          <label htmlFor={sliderId} className="text-sm font-medium text-ink">
            {t('advisor.batterySize')}
          </label>
          <output htmlFor={sliderId} className="numeric text-sm font-semibold text-primary">
            {t('unit.kwhValue', { value: size })}
          </output>
        </div>
        <input
          id={sliderId}
          type="range"
          min={BATTERY_SIZE_RANGE_KWH.min}
          max={BATTERY_SIZE_RANGE_KWH.max}
          step={BATTERY_SIZE_RANGE_KWH.step}
          value={size}
          disabled={!enabled}
          aria-valuetext={t('unit.kwhValue', { value: size })}
          onChange={(event: ChangeEvent<HTMLInputElement>) => onSize(Number(event.target.value))}
          className="h-11 w-full cursor-pointer disabled:cursor-not-allowed"
        />
        <div className="numeric flex justify-between text-xs text-ink-subtle">
          <span>{t('unit.kwhValue', { value: BATTERY_SIZE_RANGE_KWH.min })}</span>
          <span>{t('unit.kwhValue', { value: BATTERY_SIZE_RANGE_KWH.max })}</span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Results */
function ResultRow({ label, value, unit, hint, swatch }: { readonly label: string; readonly value: string; readonly unit?: string; readonly hint?: string; readonly swatch?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2.5">
      <dt className="flex min-w-0 items-center gap-2 text-[0.8125rem] text-ink-muted">
        {swatch}
        <span className="min-w-0">
          {label}
          {hint !== undefined && <span className="block text-xs text-ink-subtle">{hint}</span>}
        </span>
      </dt>
      <dd className="flex shrink-0 items-baseline gap-1">
        <span className="numeric text-[0.9375rem] font-semibold text-ink">{value}</span>
        {unit !== undefined && <span className="text-xs text-ink-subtle">{unit}</span>}
      </dd>
    </div>
  );
}

function Results({ balance, battery }: { readonly balance: Balance; readonly battery: boolean }) {
  const { t, fmt } = useT();
  const kwhYear = t('unit.kwhPerYear');
  const share = (value: number) => (balance.production <= 0 ? 0 : (value / balance.production) * 100);
  const segments: readonly { readonly flow: HouseFlow; readonly value: number; readonly label: string }[] = [
    { flow: 'solarToHome', value: balance.direct, label: t('advisor.split.direct') },
    ...(battery ? [{ flow: 'solarToBattery' as const, value: balance.battery, label: t('advisor.split.battery') }] : []),
    { flow: 'solarToGrid', value: balance.exported, label: t('advisor.split.export') },
  ];
  return (
    <div aria-live="polite">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[0.8125rem] font-medium text-ink-muted">{t('advisor.annualProduction')}</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span className="numeric text-[2.25rem] font-semibold leading-none tracking-[-0.03em] text-ink">{fmt.number(balance.production, 0)}</span>
            <span className="text-sm text-ink-subtle">{kwhYear}</span>
          </p>
        </div>
        <ProvenanceBadge provenance="estimated" />
      </div>

      <div className="mt-5">
        <p className="mb-2 text-xs font-medium text-ink-muted">{t('advisor.whereItGoes')}</p>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-sunken" role="img" aria-label={segments.map((segment) => `${segment.label} ${fmt.percent(share(segment.value), 0)}`).join(', ')}>
          {segments.map((segment) => (
            <span key={segment.flow} data-flow={segment.flow} className="flow-fill h-full transition-[width] duration-500 ease-fluid" style={{ width: `${share(segment.value).toFixed(2)}%` }} />
          ))}
        </div>
        <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
          {segments.map((segment) => (
            <li key={segment.flow} className="flex items-center gap-1.5">
              <FlowSwatch flow={segment.flow} />
              {segment.label}
              <span className="numeric font-medium text-ink">{fmt.percent(share(segment.value), 0)}</span>
            </li>
          ))}
        </ul>
      </div>

      <dl className="mt-4 divide-y divide-line-subtle">
        <ResultRow label={t('advisor.result.demand')} hint={t('advisor.result.demandHint')} value={balance.demand === null ? '—' : fmt.number(balance.demand, 0)} unit={kwhYear} />
        <ResultRow
          label={t('advisor.selfConsumption')}
          hint={t('advisor.result.selfHint', { pct: fmt.percent(balance.production <= 0 ? 0 : (balance.selfUsed / balance.production) * 100, 0) })}
          value={fmt.number(balance.selfUsed, 0)}
          unit={kwhYear}
          swatch={<FlowSwatch flow="solarToHome" />}
        />
        {battery && <ResultRow label={t('advisor.result.battery')} hint={t('advisor.result.batteryHint')} value={fmt.number(balance.battery, 0)} unit={kwhYear} swatch={<FlowSwatch flow="solarToBattery" />} />}
        <ResultRow label={t('advisor.exported')} value={fmt.number(balance.exported, 0)} unit={kwhYear} swatch={<FlowSwatch flow="solarToGrid" />} />
        <ResultRow label={t('advisor.result.coverage')} hint={t('advisor.result.coverageHint')} value={balance.coveragePct === null ? '—' : fmt.percent(balance.coveragePct, 0)} />
        <ResultRow label={t('advisor.co2Avoided')} value={fmt.number(balance.co2, 0)} unit={t('unit.kgPerYear')} swatch={<Leaf aria-hidden="true" className="size-3.5 text-success-ink" />} />
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------ Part details */
const PART_KEYS: Readonly<Record<HouseComponent, { readonly title: 'advisor.part.roof.title' | 'advisor.part.inverter.title' | 'advisor.part.battery.title' | 'advisor.part.house.title' | 'advisor.part.grid.title'; readonly body: 'advisor.part.roof.body' | 'advisor.part.inverter.body' | 'advisor.part.battery.body' | 'advisor.part.house.body' | 'advisor.part.grid.body' }>> = {
  roof: { title: 'advisor.part.roof.title', body: 'advisor.part.roof.body' },
  inverter: { title: 'advisor.part.inverter.title', body: 'advisor.part.inverter.body' },
  battery: { title: 'advisor.part.battery.title', body: 'advisor.part.battery.body' },
  house: { title: 'advisor.part.house.title', body: 'advisor.part.house.body' },
  grid: { title: 'advisor.part.grid.title', body: 'advisor.part.grid.body' },
};

function PartDetail({ part, input, balance }: { readonly part: HouseComponent; readonly input: SolarAdvisorInput | null; readonly balance: Balance | null }) {
  const { t, fmt } = useT();
  const figure = (() => {
    if (input === null || balance === null) return null;
    switch (part) {
      case 'roof':
        return t('advisor.part.roof.figure', { kwp: input.capacityKwp, panels: panelCount(input.capacityKwp), kwh: fmt.number(balance.production, 0) });
      case 'inverter':
        return t('advisor.part.inverter.figure', { kwp: input.capacityKwp });
      case 'battery':
        return input.batteryEnabled ? t('advisor.part.battery.figure', { size: input.batteryKwh, kwh: fmt.number(balance.battery, 0) }) : t('advisor.part.battery.none');
      case 'house':
        return balance.demand === null ? null : t('advisor.part.house.figure', { kwh: fmt.number(balance.demand, 0) });
      case 'grid':
        return t('advisor.part.grid.figure', { out: fmt.number(balance.exported, 0), in: balance.imported === null ? '—' : fmt.number(balance.imported, 0) });
    }
  })();
  return (
    <div className="animate-fade-in">
      <p className="text-sm font-semibold text-ink">{t(PART_KEYS[part].title)}</p>
      <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-muted">{t(PART_KEYS[part].body)}</p>
      {figure !== null && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[0.8125rem] font-medium text-ink">
          <span className="numeric">{figure}</span>
          <ToneBadge tone="estimated">{t('provenance.estimated')}</ToneBadge>
        </p>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- Concepts */
const CONCEPTS = ['capacity', 'production', 'selfConsumption', 'storage', 'export'] as const;

function Concepts() {
  const { t } = useT();
  return (
    <section aria-labelledby="concepts-title" className="rounded-xl border border-line bg-surface">
      <h2 id="concepts-title" className="flex items-center gap-2 px-5 pb-1 pt-4 text-sm font-semibold text-ink">
        <GraduationCap aria-hidden="true" className="size-4 text-ink-subtle" />
        {t('advisor.concepts.title')}
      </h2>
      <div className="divide-y divide-line-subtle px-5 pb-2">
        {CONCEPTS.map((concept) => (
          <details key={concept} className="group py-1">
            <summary className="flex min-h-11 list-none items-center justify-between gap-3 text-[0.8125rem] font-medium text-ink focus-ring [&::-webkit-details-marker]:hidden">
              {t(`advisor.concept.${concept}.title`)}
              <ArrowRight aria-hidden="true" className="size-3.5 text-ink-subtle transition-transform group-open:rotate-90" />
            </summary>
            <p className="pb-3 text-[0.8125rem] leading-relaxed text-ink-muted">{t(`advisor.concept.${concept}.body`)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------- Page */
export function GreenAdvisorPage({ user }: PageProps) {
  const { t, fmt } = useT();
  const [capacity, setCapacity] = useState<SolarCapacityKwp | null>(null);
  const [batteryEnabled, setBatteryEnabled] = useState(false);
  const [batteryKwh, setBatteryKwh] = useState(10);
  const [step, setStep] = useState<Step>(0);
  const [setupDone, setSetupDone] = useState(false);
  const [scene, setScene] = useState<Scene>('midday');
  const [paused, setPaused] = useState(false);
  const [part, setPart] = useState<HouseComponent | null>(null);
  const houseId = user.houseId ?? '';
  const enabled = user.houseId !== null && capacity !== null;
  const input: SolarAdvisorInput | null = capacity === null ? null : { capacityKwp: capacity, batteryEnabled, batteryKwh };
  const key = `${houseId}:${String(capacity)}`;
  const estimate = useDataQuery(`solar:${key}:${String(batteryEnabled)}:${batteryKwh.toString()}`, (s) => s.estimateSolar(houseId, input ?? { capacityKwp: 5, batteryEnabled, batteryKwh }), { enabled });
  const baseline = useDataQuery(`solar:${key}:false:${batteryKwh.toString()}`, (s) => s.estimateSolar(houseId, { capacityKwp: capacity ?? 5, batteryEnabled: false, batteryKwh }), {
    enabled: enabled && batteryEnabled,
  });

  if (user.houseId === null) return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;

  const balance = estimate.data === undefined || (batteryEnabled && baseline.data === undefined) ? null : balanceOf(estimate.data, batteryEnabled ? baseline.data : undefined);
  const weights = balance === null ? undefined : flowWeights(balance, scene, batteryEnabled);
  const activeFlows = weights === undefined ? [] : (Object.keys(weights) as HouseFlow[]).filter((flow) => (weights[flow] ?? 0) > 0);
  const labels = Object.fromEntries(HOUSE_COMPONENTS.map((id) => [id, t(PART_KEYS[id].title)])) as Record<HouseComponent, string>;
  const steps = [t('advisor.step.capacity'), t('advisor.step.battery'), t('advisor.step.results')];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <p className="text-eyebrow uppercase text-ink-subtle">{t('nav.advisor')}</p>
          <h1 className="mt-1.5 text-[1.75rem] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-display">{t('advisor.heroTitle')}</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">{t('advisor.description')}</p>
        </div>
        <ToneBadge tone="estimated" icon={GraduationCap} title={t('advisor.disclaimerBody')}>
          {t('advisor.educationalBadge')}
        </ToneBadge>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {/* Left: the house is the centrepiece. */}
        <section aria-label={t('advisor.houseRegion')} className="card house-stage self-start overflow-hidden lg:sticky lg:top-20">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-5">
            <Segmented
              ariaLabel={t('advisor.sceneLabel')}
              value={scene}
              onChange={setScene}
              options={[
                { value: 'midday', label: t('advisor.scene.midday') },
                { value: 'evening', label: t('advisor.scene.evening') },
              ]}
            />
            <div className="flex items-center gap-1.5">
              <ToneBadge tone="simulated">{t('advisor.flowsBadge')}</ToneBadge>
              <IconButton label={paused ? t('advisor.play') : t('advisor.pause')} icon={paused ? Play : Pause} onClick={() => setPaused((value) => !value)} pressed={paused} className="surface-glass" />
            </div>
          </div>

          <div className="px-2 pb-1 pt-2 sm:px-6">
            <IsoHouse
              variant="cutaway"
              capacityKwp={capacity ?? 0}
              battery={batteryEnabled && capacity !== null}
              flows={capacity === null ? undefined : weights}
              paused={paused}
              selected={part}
              onSelect={(id) => setPart((current) => (current === id ? null : id))}
              labels={labels}
              title={t('advisor.houseAlt')}
            />
          </div>

          <div className="surface-glass relative z-10 mx-3 mb-3 rounded-xl px-4 py-3.5 sm:mx-4 sm:mb-4">
            {part !== null ? (
              <PartDetail part={part} input={input} balance={balance} />
            ) : activeFlows.length > 0 && balance !== null ? (
              <div>
                <p className="text-xs font-medium text-ink-muted">{t(`advisor.sceneCaption.${scene}`)}</p>
                <ul className="mt-2 grid gap-x-5 gap-y-1.5 sm:grid-cols-2">
                  {activeFlows.map((flow) => {
                    const value = flowValue(flow, balance);
                    return (
                      <li key={flow} className="flex items-center justify-between gap-2 text-[0.8125rem]">
                        <span className="flex items-center gap-2 text-ink">
                          <FlowSwatch flow={flow} />
                          {t(FLOW_LABEL[flow])}
                        </span>
                        <span className="numeric text-ink-muted">{value === null ? '—' : t('advisor.perYear', { value: fmt.number(value, 0) })}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-subtle">
                  <MousePointerClick aria-hidden="true" className="size-3.5" />
                  {t('advisor.clickParts')}
                </p>
              </div>
            ) : (
              <p className="flex items-center gap-2 text-[0.8125rem] text-ink-muted">
                <MousePointerClick aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" />
                {capacity === null ? t('advisor.startHint') : t('advisor.clickParts')}
              </p>
            )}
          </div>
        </section>

        {/* Right: guided setup, then full configuration + results. */}
        <div className="min-w-0 space-y-6">
          {!setupDone ? (
            <section aria-labelledby="setup-title" className="card p-5 sm:p-6">
              <ol className="mb-5 flex items-center gap-2" aria-label={t('advisor.stepsLabel')}>
                {steps.map((label, index) => (
                  <li key={label} className="flex min-w-0 flex-1 flex-col gap-1.5" aria-current={index === step ? 'step' : undefined}>
                    <span className={cn('h-1 rounded-full transition-colors', index <= step ? 'bg-primary' : 'bg-surface-sunken')} />
                    <span className={cn('truncate text-xs', index === step ? 'font-semibold text-ink' : 'text-ink-subtle')}>
                      {index + 1}. {label}
                    </span>
                  </li>
                ))}
              </ol>

              {step === 0 && (
                <div className="animate-fade-in">
                  <h2 id="setup-title" className="text-lg font-semibold tracking-[-0.01em] text-ink">
                    {t('advisor.step.capacityTitle')}
                  </h2>
                  <p className="mb-4 mt-1 text-[0.8125rem] leading-relaxed text-ink-muted">{t('advisor.step.capacityBody')}</p>
                  <CapacityChoice value={capacity} onChange={setCapacity} large />
                </div>
              )}
              {step === 1 && (
                <div className="animate-fade-in">
                  <h2 id="setup-title" className="text-lg font-semibold tracking-[-0.01em] text-ink">
                    {t('advisor.step.batteryTitle')}
                  </h2>
                  <p className="mb-4 mt-1 text-[0.8125rem] leading-relaxed text-ink-muted">{t('advisor.step.batteryBody')}</p>
                  <BatteryControls enabled={batteryEnabled} size={batteryKwh} onEnabled={setBatteryEnabled} onSize={setBatteryKwh} />
                </div>
              )}
              {step === 2 && (
                <div className="animate-fade-in">
                  <h2 id="setup-title" className="mb-4 text-lg font-semibold tracking-[-0.01em] text-ink">
                    {t('advisor.step.resultsTitle')}
                  </h2>
                  {balance === null ? <LoadingBlock lines={5} /> : <Results balance={balance} battery={batteryEnabled} />}
                </div>
              )}

              <div className="mt-6 flex items-center justify-between gap-2">
                <Button variant="ghost" icon={ArrowLeft} disabled={step === 0} onClick={() => setStep((current) => (current === 2 ? 1 : 0))}>
                  {t('advisor.back')}
                </Button>
                {step < 2 ? (
                  <Button variant="primary" disabled={capacity === null} onClick={() => setStep((current) => (current === 0 ? 1 : 2))}>
                    {t('advisor.next')}
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Button>
                ) : (
                  <Button variant="primary" icon={Check} onClick={() => setSetupDone(true)}>
                    {t('advisor.finishSetup')}
                  </Button>
                )}
              </div>
            </section>
          ) : (
            <>
              <section aria-labelledby="config-title" className="card p-5 sm:p-6">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2 id="config-title" className="flex items-center gap-2 text-[0.9375rem] font-semibold text-ink">
                    <BatteryCharging aria-hidden="true" className="size-4 text-ink-subtle" />
                    {t('advisor.controlsTitle')}
                  </h2>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={RotateCcw}
                    onClick={() => {
                      setSetupDone(false);
                      setStep(0);
                    }}
                  >
                    {t('advisor.restartGuide')}
                  </Button>
                </div>
                <div className="space-y-5">
                  <div>
                    <p className="mb-2 text-sm font-medium text-ink">{t('advisor.capacity')}</p>
                    <CapacityChoice value={capacity} onChange={setCapacity} large={false} />
                    <p className="mt-2 text-xs text-ink-muted">{t('advisor.capacityHint')}</p>
                  </div>
                  <BatteryControls enabled={batteryEnabled} size={batteryKwh} onEnabled={setBatteryEnabled} onSize={setBatteryKwh} />
                </div>
              </section>
              <section aria-labelledby="results-title" className="card p-5 sm:p-6">
                <h2 id="results-title" className="sr-only">
                  {t('advisor.step.resultsTitle')}
                </h2>
                {balance === null ? <LoadingBlock lines={6} /> : <Results balance={balance} battery={batteryEnabled} />}
              </section>
            </>
          )}

          <Concepts />

          <InlineAlert tone="estimated" icon={GraduationCap}>
            <strong className="font-semibold">{t('advisor.disclaimerTitle')}</strong> {t('advisor.disclaimerBody')}
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs marker:text-ink-subtle">
              <li>{t('advisor.assumptionYield')}</li>
              <li>{t('advisor.assumptionProfile')}</li>
              <li>{t('advisor.assumptionEmission')}</li>
              <li>{t('advisor.assumptionNoFinance')}</li>
              <li>{t('advisor.assumptionFlows')}</li>
            </ul>
          </InlineAlert>
        </div>
      </div>
    </div>
  );
}
