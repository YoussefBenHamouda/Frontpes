import { useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BatteryCharging, Check, GraduationCap, Leaf, Minus, MousePointerClick, Pause, Play, Plus, RotateCcw, Sun } from 'lucide-react';
import type { PanelWattage, RoofOrientation, SolarAdvisorEstimate, SolarAdvisorInput } from '@/types';
import { BATTERY_SIZE_RANGE_KWH, PANEL_AREA_M2, PANEL_COUNT_PRESETS, PANEL_COUNT_RANGE, PANEL_WATTAGES, ROOF_ORIENTATIONS } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { ProvenanceBadge, ToneBadge } from '@/components/ui/Badges';
import { Button, IconButton } from '@/components/ui/Button';
import { Metric } from '@/components/ui/Card';
import { EmptyState, InlineAlert, LoadingBlock } from '@/components/ui/Feedback';
import { Segmented, Switch } from '@/components/ui/Form';
import { HOUSE_COMPONENTS, IsoHouse, type FlowWeights, type HouseComponent, type HouseFlow } from './house/IsoHouse';

type Scene = 'midday' | 'evening';
/** `today` shows the home as measured (grid only); `solar` shows the simulated installation. */
type Mode = 'today' | 'solar';
type Step = 0 | 1 | 2;

/** The user's design: every value is free within its range. */
interface ArrayConfig {
  readonly panelCount: number;
  readonly panelWattage: PanelWattage;
  readonly orientation: RoofOrientation;
}

const DEFAULT_ARRAY: ArrayConfig = { panelCount: 12, panelWattage: 450, orientation: 'south' };

const clampStep = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

/** Annual energy balance of one estimate. */
interface Balance {
  readonly production: number;
  readonly demand: number;
  readonly selfUsed: number;
  readonly direct: number;
  readonly battery: number;
  readonly exported: number;
  readonly imported: number;
  readonly coveragePct: number;
  readonly eveningPct: number;
  readonly co2: number;
}

function balanceOf(estimate: SolarAdvisorEstimate): Balance {
  const selfUsed = estimate.directSelfUseKwh + estimate.batteryToHomeKwh;
  const demand = estimate.basisAnnualConsumptionKwh;
  return {
    production: estimate.annualProductionKwh,
    demand,
    selfUsed,
    direct: estimate.directSelfUseKwh,
    battery: estimate.batteryToHomeKwh,
    exported: estimate.exportKwh,
    imported: estimate.gridImportKwh,
    coveragePct: demand <= 0 ? 0 : Math.min(100, (selfUsed / demand) * 100),
    eveningPct: estimate.eveningCoveragePct,
    co2: estimate.co2AvoidedKgPerYear,
  };
}

/** Line thickness follows each flow's share; zero flows disappear. */
function flowWeights(balance: Balance, scene: Scene): FlowWeights {
  const scale = (value: number, total: number) => (total <= 0 || value <= 0 ? 0 : Math.max(0.16, Math.min(1, value / total)));
  if (scene === 'midday') {
    return {
      solarToHome: scale(balance.direct, balance.production),
      solarToBattery: scale(balance.battery, balance.production),
      solarToGrid: scale(balance.exported, balance.production),
    };
  }
  const evening = balance.eveningPct / 100;
  const batteryShare = balance.selfUsed <= 0 ? 0 : (balance.battery / balance.selfUsed) * evening;
  return {
    batteryToHome: batteryShare > 0 ? Math.max(0.16, Math.min(1, batteryShare * 1.4)) : 0,
    gridToHome: Math.max(0.16, Math.min(1, 1 - batteryShare)),
  };
}

const FLOW_LABEL: Readonly<Record<HouseFlow, 'advisor.flow.solarToHome' | 'advisor.flow.solarToBattery' | 'advisor.flow.solarToGrid' | 'advisor.flow.batteryToHome' | 'advisor.flow.gridToHome'>> = {
  solarToHome: 'advisor.flow.solarToHome',
  solarToBattery: 'advisor.flow.solarToBattery',
  solarToGrid: 'advisor.flow.solarToGrid',
  batteryToHome: 'advisor.flow.batteryToHome',
  gridToHome: 'advisor.flow.gridToHome',
};

function flowValue(flow: HouseFlow, balance: Balance): number {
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
interface StepperSliderProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly valueText: string;
  readonly decreaseLabel: string;
  readonly increaseLabel: string;
  readonly onChange: (value: number) => void;
  readonly disabled?: boolean;
  readonly minLabel: string;
  readonly maxLabel: string;
}

/** Continuous slider with − / + buttons (1-unit steps), for touch and keyboard alike. */
function StepperSlider({ label, value, min, max, valueText, decreaseLabel, increaseLabel, onChange, disabled = false, minLabel, maxLabel }: StepperSliderProps) {
  const sliderId = useId();
  return (
    <div className={cn('transition-opacity', disabled && 'opacity-45')}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={sliderId} className="text-sm font-medium text-ink">
          {label}
        </label>
        <output htmlFor={sliderId} className="numeric text-sm font-semibold text-primary" aria-live="polite">
          {valueText}
        </output>
      </div>
      <div className="flex items-center gap-1.5">
        <IconButton label={decreaseLabel} icon={Minus} disabled={disabled || value <= min} onClick={() => onChange(clampStep(value - 1, min, max))} className="border-line" />
        <input
          id={sliderId}
          type="range"
          min={min}
          max={max}
          step={1}
          value={value}
          disabled={disabled}
          aria-valuetext={valueText}
          onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(clampStep(Number(event.target.value), min, max))}
          className="h-11 min-w-0 flex-1 cursor-pointer disabled:cursor-not-allowed"
        />
        <IconButton label={increaseLabel} icon={Plus} disabled={disabled || value >= max} onClick={() => onChange(clampStep(value + 1, min, max))} className="border-line" />
      </div>
      <div className="numeric flex justify-between px-12 text-xs text-ink-subtle max-md:px-14">
        <span>{minLabel}</span>
        <span>{maxLabel}</span>
      </div>
    </div>
  );
}

function ArrayControls({ config, onChange }: { readonly config: ArrayConfig; readonly onChange: (next: ArrayConfig) => void }) {
  const { t, fmt } = useT();
  const kwp = (config.panelCount * config.panelWattage) / 1000;
  const area = config.panelCount * PANEL_AREA_M2[config.panelWattage];
  return (
    <div className="space-y-5">
      <div>
        <StepperSlider
          label={t('advisor.panels')}
          value={config.panelCount}
          min={PANEL_COUNT_RANGE.min}
          max={PANEL_COUNT_RANGE.max}
          valueText={t('advisor.panelsCount', { count: config.panelCount })}
          decreaseLabel={t('advisor.panelsDecrease')}
          increaseLabel={t('advisor.panelsIncrease')}
          minLabel={PANEL_COUNT_RANGE.min.toString()}
          maxLabel={PANEL_COUNT_RANGE.max.toString()}
          onChange={(panelCount) => onChange({ ...config, panelCount })}
        />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="me-1 text-xs text-ink-muted">{t('advisor.presetsLabel')}</span>
          {PANEL_COUNT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={config.panelCount === preset}
              onClick={() => onChange({ ...config, panelCount: preset })}
              className={cn('numeric min-h-9 rounded-full border px-3 text-[0.8125rem] font-medium focus-ring max-md:min-h-11', config.panelCount === preset ? 'border-primary bg-primary-soft text-primary' : 'border-line text-ink-muted hover:bg-surface-hover')}
            >
              {t('advisor.panelsCount', { count: preset })}
            </button>
          ))}
        </div>
        <p className="numeric mt-2 flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
          <Sun aria-hidden="true" className="size-3.5 text-ink-subtle" />
          {t('advisor.arraySummary', { kwp: fmt.number(kwp, 2, 1), area: fmt.number(area, 0) })}
        </p>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-ink">{t('advisor.wattage')}</p>
        <Segmented
          ariaLabel={t('advisor.wattage')}
          value={config.panelWattage.toString()}
          onChange={(next) => {
            const wattage = PANEL_WATTAGES.find((option) => option.toString() === next);
            if (wattage !== undefined) onChange({ ...config, panelWattage: wattage });
          }}
          options={PANEL_WATTAGES.map((option) => ({ value: option.toString(), label: t('advisor.wattageValue', { value: option }) }))}
          className="w-full [&>button]:flex-1"
        />
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-ink">{t('advisor.orientation')}</p>
        <Segmented
          ariaLabel={t('advisor.orientation')}
          value={config.orientation}
          onChange={(orientation) => onChange({ ...config, orientation })}
          options={ROOF_ORIENTATIONS.map((option) => ({ value: option, label: t(`advisor.orientation.${option}`) }))}
          className="w-full [&>button]:flex-1"
        />
        <p className="mt-1.5 text-xs text-ink-muted">{t('advisor.orientationHint')}</p>
      </div>
    </div>
  );
}

function BatteryControls({ enabled, size, onEnabled, onSize }: { readonly enabled: boolean; readonly size: number; readonly onEnabled: (value: boolean) => void; readonly onSize: (value: number) => void }) {
  const { t } = useT();
  return (
    <div className="space-y-4">
      <Switch checked={enabled} onChange={onEnabled} label={t('advisor.battery')} description={t('advisor.batteryHint')} />
      <StepperSlider
        label={t('advisor.batterySize')}
        value={size}
        min={BATTERY_SIZE_RANGE_KWH.min}
        max={BATTERY_SIZE_RANGE_KWH.max}
        valueText={t('unit.kwhValue', { value: size })}
        decreaseLabel={t('advisor.batteryDecrease')}
        increaseLabel={t('advisor.batteryIncrease')}
        minLabel={t('unit.kwhValue', { value: BATTERY_SIZE_RANGE_KWH.min })}
        maxLabel={t('unit.kwhValue', { value: BATTERY_SIZE_RANGE_KWH.max })}
        disabled={!enabled}
        onChange={onSize}
      />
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

function Results({ balance, battery, estimate }: { readonly balance: Balance; readonly battery: boolean; readonly estimate: SolarAdvisorEstimate }) {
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
        <ResultRow
          label={t('advisor.result.system')}
          hint={t('advisor.result.systemHint', { count: estimate.input.panelCount, watt: estimate.input.panelWattage, area: fmt.number(estimate.panelAreaM2, 0), orientation: t(`advisor.orientation.${estimate.input.orientation}`) })}
          value={fmt.number(estimate.capacityKwp, 2, 1)}
          unit={t('unit.kwp')}
          swatch={<Sun aria-hidden="true" className="size-3.5 text-ink-subtle" />}
        />
        <ResultRow label={t('advisor.result.demand')} hint={t('advisor.result.demandHint')} value={fmt.number(balance.demand, 0)} unit={kwhYear} />
        <ResultRow
          label={t('advisor.selfConsumption')}
          hint={t('advisor.result.selfHint', { pct: fmt.percent(balance.production <= 0 ? 0 : (balance.selfUsed / balance.production) * 100, 0) })}
          value={fmt.number(balance.selfUsed, 0)}
          unit={kwhYear}
          swatch={<FlowSwatch flow="solarToHome" />}
        />
        {battery && <ResultRow label={t('advisor.result.battery')} hint={t('advisor.result.batteryHint')} value={fmt.number(balance.battery, 0)} unit={kwhYear} swatch={<FlowSwatch flow="solarToBattery" />} />}
        <ResultRow label={t('advisor.exported')} value={fmt.number(balance.exported, 0)} unit={kwhYear} swatch={<FlowSwatch flow="solarToGrid" />} />
        <ResultRow label={t('advisor.result.coverage')} hint={t('advisor.result.coverageHint')} value={fmt.percent(balance.coveragePct, 0)} />
        <ResultRow label={t('advisor.result.evening')} hint={t('advisor.result.eveningHint')} value={fmt.percent(balance.eveningPct, 0)} swatch={battery ? <FlowSwatch flow="batteryToHome" /> : undefined} />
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

function PartDetail({ part, estimate, balance }: { readonly part: HouseComponent; readonly estimate: SolarAdvisorEstimate | null; readonly balance: Balance | null }) {
  const { t, fmt } = useT();
  const figure = (() => {
    if (estimate === null || balance === null) return null;
    const input: SolarAdvisorInput = estimate.input;
    const kwp = fmt.number(estimate.capacityKwp, 2, 1);
    switch (part) {
      case 'roof':
        return t('advisor.part.roof.figure', { kwp, panels: input.panelCount, kwh: fmt.number(balance.production, 0) });
      case 'inverter':
        return t('advisor.part.inverter.figure', { kwp });
      case 'battery':
        return input.batteryEnabled && input.batteryKwh > 0 ? t('advisor.part.battery.figure', { size: input.batteryKwh, kwh: fmt.number(balance.battery, 0) }) : t('advisor.part.battery.none');
      case 'house':
        return t('advisor.part.house.figure', { kwh: fmt.number(balance.demand, 0) });
      case 'grid':
        return t('advisor.part.grid.figure', { out: fmt.number(balance.exported, 0), in: fmt.number(balance.imported, 0) });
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
    <section aria-labelledby="concepts-title" className="section-rule">
      <h2 id="concepts-title" className="flex items-center gap-2 pb-1 text-sm font-semibold text-ink">
        <GraduationCap aria-hidden="true" className="size-4 text-ink-subtle" />
        {t('advisor.concepts.title')}
      </h2>
      <div className="row-list">
        {CONCEPTS.map((concept) => (
          <details key={concept} className="group py-1">
            <summary className="flex min-h-11 list-none items-center justify-between gap-3 text-[0.8125rem] font-medium text-ink focus-ring [&::-webkit-details-marker]:hidden">
              {t(`advisor.concept.${concept}.title`)}
              <ArrowRight aria-hidden="true" className="size-3.5 text-ink-subtle transition-transform group-open:rotate-90 rtl:-scale-x-100" />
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
  const [array, setArrayState] = useState<ArrayConfig>(DEFAULT_ARRAY);
  const [mode, setMode] = useState<Mode>('today');
  const [batteryEnabled, setBatteryEnabledState] = useState(false);
  const [batteryKwh, setBatteryKwhState] = useState(10);
  const [step, setStep] = useState<Step>(0);
  const [setupDone, setSetupDone] = useState(false);
  const [scene, setScene] = useState<Scene>('midday');
  const [paused, setPaused] = useState(false);
  const [part, setPart] = useState<HouseComponent | null>(null);
  const houseId = user.houseId ?? '';
  // Same cache key as Home and Consumption: the measured 30-day total.
  const measured = useDataQuery(`consumption:${houseId}:monthly`, (s) => s.getConsumptionSeries(houseId, 'monthly'), { enabled: user.houseId !== null, refreshIntervalMs: 300_000 });
  // Any change to the design is a request to see it on the house.
  const setArray = (next: ArrayConfig) => {
    setArrayState(next);
    setMode('solar');
  };
  const setBatteryEnabled = (value: boolean) => {
    setBatteryEnabledState(value);
    setMode('solar');
  };
  const setBatteryKwh = (value: number) => {
    setBatteryKwhState(value);
    setMode('solar');
  };
  const input: SolarAdvisorInput = { ...array, batteryEnabled, batteryKwh };
  const key = `solar:${houseId}:${array.panelCount.toString()}:${array.panelWattage.toString()}:${array.orientation}:${String(batteryEnabled)}:${batteryKwh.toString()}`;
  const estimateQuery = useDataQuery(key, (s) => s.estimateSolar(houseId, input), { enabled: user.houseId !== null });
  // Keep the last result on screen while the next one is computed, so sliders never flash a loader.
  const lastEstimate = useRef<SolarAdvisorEstimate | null>(null);
  if (estimateQuery.data !== undefined) lastEstimate.current = estimateQuery.data;
  const estimate = estimateQuery.data ?? lastEstimate.current;

  if (user.houseId === null) return <EmptyState title={t('client.noMeterTitle')} description={t('client.noMeterBody')} />;

  const solarView = mode === 'solar';
  const battery = batteryEnabled && batteryKwh > 0;
  const balance = estimate === null ? null : balanceOf(estimate);
  const weights = balance === null || array.panelCount === 0 ? undefined : flowWeights(balance, scene);
  const activeFlows = weights === undefined ? [] : (Object.keys(weights) as HouseFlow[]).filter((flow) => (weights[flow] ?? 0) > 0);
  const labels = Object.fromEntries(HOUSE_COMPONENTS.map((id) => [id, t(PART_KEYS[id].title)])) as Record<HouseComponent, string>;
  const steps = [t('advisor.step.capacity'), t('advisor.step.battery'), t('advisor.step.results')];

  return (
    <div className="space-y-10">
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

      <section aria-labelledby="compare-title">
        <h2 id="compare-title" className="mb-3 text-eyebrow uppercase text-ink-subtle">
          {t('advisor.compare.title')}
        </h2>
        <div className="metric-strip grid-cols-1 sm:grid-cols-3">
          <Metric
            label={t('advisor.compare.gridToday')}
            badge={<ProvenanceBadge provenance="measured" />}
            value={measured.data?.totalKwh === undefined || measured.data.totalKwh === null ? '—' : fmt.number(measured.data.totalKwh, 1)}
            unit={t('unit.kwh')}
          />
          <Metric
            label={t('advisor.compare.gridWithDesign')}
            badge={<ProvenanceBadge provenance="estimated" />}
            value={balance === null ? '—' : fmt.number(balance.imported, 0)}
            unit={t('unit.kwhPerYear')}
          />
          <Metric
            label={t('advisor.result.coverage')}
            badge={<ProvenanceBadge provenance="estimated" />}
            value={balance === null ? '—' : fmt.percent(balance.coveragePct, 0)}
            hint={t('advisor.result.coverageHint')}
          />
        </div>
        <p className="mt-2 text-xs leading-relaxed text-ink-subtle">{t('advisor.compare.note')}</p>
      </section>

      <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {/* Left: the house is the centrepiece. */}
        <section aria-label={t('advisor.houseRegion')} className="house-stage self-start overflow-hidden rounded-2xl lg:sticky lg:top-20">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-5">
            <Segmented
              ariaLabel={t('advisor.mode.label')}
              value={mode}
              onChange={setMode}
              options={[
                { value: 'today', label: t('advisor.mode.today') },
                { value: 'solar', label: t('advisor.mode.solar') },
              ]}
            />
            <ProvenanceBadge provenance={solarView ? 'estimated' : 'measured'} />
          </div>
          {solarView && (
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-4 pt-2.5 sm:px-5">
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
          )}

          <div className="px-2 pb-1 pt-2 sm:px-6">
            <IsoHouse
              variant="cutaway"
              panels={solarView ? array.panelCount : 0}
              panelWattage={array.panelWattage}
              batteryKwh={solarView && batteryEnabled ? batteryKwh : 0}
              flows={solarView ? (weights ?? { gridToHome: 0.6 }) : { gridToHome: 0.6 }}
              paused={solarView && paused}
              selected={part}
              onSelect={(id) => setPart((current) => (current === id ? null : id))}
              labels={labels}
              title={t('advisor.houseAlt')}
            />
          </div>

          <div className="relative z-10 mx-3 mb-3 rounded-xl bg-surface-glass px-4 py-3.5 backdrop-blur-md sm:mx-4 sm:mb-4">
            {part !== null ? (
              <PartDetail part={part} estimate={solarView ? estimate : null} balance={solarView ? balance : null} />
            ) : !solarView ? (
              <div>
                <p className="text-xs font-medium text-ink-muted">{t('advisor.today.caption')}</p>
                <div className="mt-2 flex items-center justify-between gap-2 text-[0.8125rem]">
                  <span className="flex items-center gap-2 text-ink">
                    <FlowSwatch flow="gridToHome" />
                    {t('advisor.today.last30')}
                  </span>
                  <span className="numeric font-medium text-ink">
                    {measured.data?.totalKwh === undefined || measured.data.totalKwh === null ? '—' : t('unit.kwhValue', { value: fmt.number(measured.data.totalKwh, 1) })}
                  </span>
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-subtle">
                  <Sun aria-hidden="true" className="size-3.5" />
                  {t('advisor.today.hint')}
                </p>
              </div>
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
                        <span className="numeric text-ink-muted">{t('advisor.perYear', { value: fmt.number(value, 0) })}</span>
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
                {array.panelCount === 0 ? t('advisor.startHint') : t('advisor.clickParts')}
              </p>
            )}
          </div>
        </section>

        {/* Right: guided setup, then full configuration + results. */}
        <div className="min-w-0 space-y-8">
          <div className="band p-5 sm:p-6">
          {!setupDone ? (
            <section aria-labelledby="setup-title">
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
                  <ArrayControls config={array} onChange={setArray} />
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
                  {balance === null || estimate === null ? <LoadingBlock lines={5} /> : <Results balance={balance} battery={battery} estimate={estimate} />}
                </div>
              )}

              <div className="mt-6 flex items-center justify-between gap-2">
                <Button variant="ghost" icon={ArrowLeft} disabled={step === 0} onClick={() => setStep((current) => (current === 2 ? 1 : 0))}>
                  {t('advisor.back')}
                </Button>
                {step < 2 ? (
                  <Button
                    variant="primary"
                    onClick={() => {
                      setMode('solar');
                      setStep((current) => (current === 0 ? 1 : 2));
                    }}
                  >
                    {t('advisor.next')}
                    <ArrowRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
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
              <section aria-labelledby="config-title">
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
                  <ArrayControls config={array} onChange={setArray} />
                  <div className="h-px bg-line-subtle" />
                  <BatteryControls enabled={batteryEnabled} size={batteryKwh} onEnabled={setBatteryEnabled} onSize={setBatteryKwh} />
                </div>
              </section>
              <section aria-labelledby="results-title" className="mt-6 border-t border-line-subtle pt-6">
                <h2 id="results-title" className="sr-only">
                  {t('advisor.step.resultsTitle')}
                </h2>
                {balance === null || estimate === null ? <LoadingBlock lines={6} /> : <Results balance={balance} battery={battery} estimate={estimate} />}
              </section>
            </>
          )}
          </div>

          <Concepts />

          <InlineAlert tone="estimated" icon={GraduationCap}>
            <strong className="font-semibold">{t('advisor.disclaimerTitle')}</strong> {t('advisor.disclaimerBody')}
            <ul className="mt-2 list-disc space-y-1 ps-4 text-xs marker:text-ink-subtle">
              <li>{t('advisor.assumptionYield')}</li>
              <li>{t('advisor.assumptionProfile')}</li>
              <li>{t('advisor.assumptionOrientation')}</li>
              <li>{t('advisor.assumptionBattery')}</li>
              <li>{t('advisor.assumptionWeather')}</li>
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
