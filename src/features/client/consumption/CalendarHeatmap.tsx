/**
 * Calendar heatmaps built only from data the meter feed provides:
 * - a 30-day calendar (daily totals) laid out Monday → Sunday
 * - today's 24 hourly buckets (the only hour-level history available)
 */
import { useMemo, useState } from 'react';
import type { ConsumptionPoint, ConsumptionSeries } from '@/types';
import { useT } from '@/i18n/useT';
import { DISPLAY_TIME_ZONE } from '@/lib/format';
import { cn } from '@/lib/cn';
import { completePoints, isIncomplete, seriesStats, variationOf } from './analysis';

const LEVELS = 5;

function levelOf(kwh: number | null, min: number, max: number): number | null {
  if (kwh === null) return null;
  if (max <= min) return 2;
  return Math.min(LEVELS - 1, Math.floor(((kwh - min) / (max - min)) * LEVELS));
}

/** 0 = Monday … 6 = Sunday, in Tunisia's time zone. */
function weekdayIndex(iso: string): number {
  const name = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: DISPLAY_TIME_ZONE }).format(new Date(iso));
  const order = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const index = order.indexOf(name);
  return index === -1 ? 0 : index;
}

function bounds(points: readonly ConsumptionPoint[]): { readonly min: number; readonly max: number } {
  const values = points.map((point) => point.kwh).filter((value): value is number => value !== null);
  return { min: values.length > 0 ? Math.min(...values) : 0, max: values.length > 0 ? Math.max(...values) : 0 };
}

export function HeatLegend() {
  const { t } = useT();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-muted">
      <span className="flex items-center gap-1.5">
        {t('heatmap.less')}
        {Array.from({ length: LEVELS }, (_, level) => (
          <span key={level} aria-hidden="true" className="heat-swatch" data-level={level} />
        ))}
        {t('heatmap.more')}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="heat-swatch" data-level="none" />
        {t('common.notYetMeasured')}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="heat-swatch is-peak" data-level={LEVELS - 1} />
        {t('consumption.legendPeak')}
      </span>
    </div>
  );
}

/** Leading day number of a localized "7 Nov" / "7 nov." label. */
function dayNumber(label: string): string {
  return /\d+/.exec(label)?.[0] ?? label;
}

export function DayCalendar({ series, selected, onSelect }: { readonly series: ConsumptionSeries; readonly selected: string | null; readonly onSelect: (start: string) => void }) {
  const { t, fmt } = useT();
  const now = Date.now();
  const complete = completePoints(series.points, series.bucket, now);
  // Colour steps span complete days only, so a partly measured today cannot flatten the scale.
  const { min, max } = bounds(complete);
  // Bars share one absolute scale (0 → highest day), so lengths compare directly.
  const barMax = bounds(series.points).max;
  const stats = seriesStats(complete);
  const weeks = useMemo(() => {
    const first = series.points[0];
    const lead = first === undefined ? 0 : weekdayIndex(first.start);
    const cells: (ConsumptionPoint | null)[] = [...Array.from({ length: lead }, () => null), ...series.points];
    const rows: (ConsumptionPoint | null)[][] = [];
    for (let index = 0; index < cells.length; index += 7) rows.push(cells.slice(index, index + 7));
    return rows;
  }, [series.points]);
  const weekdayNames = useMemo(
    () => ['2024-01-01', '2024-01-02', '2024-01-03', '2024-01-04', '2024-01-05', '2024-01-06', '2024-01-07'].map((day) => fmt.weekday(`${day}T12:00:00Z`).replace(/\s*\d+$/, '')),
    [fmt],
  );

  return (
    <div className="overflow-x-auto scrollbar-none">
      <table className="w-full table-fixed border-separate border-spacing-1 sm:border-spacing-1.5" aria-label={t('heatmap.calendarLabel')}>
        <thead>
          <tr>
            {weekdayNames.map((name) => (
              <th key={name} scope="col" className="pb-1 text-start text-[0.6875rem] font-medium uppercase tracking-wide text-ink-subtle">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, row) => (
            <tr key={row}>
              {Array.from({ length: 7 }, (_, column) => {
                const point = week[column] ?? null;
                if (point === null) return <td key={column} />;
                const partial = point.kwh !== null && isIncomplete(point, series.bucket, now);
                const level = partial ? 'partial' : levelOf(point.kwh, min, max);
                const variation = point.isPeak || partial ? null : variationOf(point.kwh, stats);
                const share = point.kwh === null || barMax <= 0 ? 0 : Math.max(0.04, point.kwh / barMax);
                const label = `${fmt.date(point.start)} · ${point.kwh === null ? t('common.notYetMeasured') : t('unit.kwhValue', { value: fmt.number(point.kwh, 1) })}${partial ? ` · ${t('heatmap.soFar')}` : ''}${point.isPeak ? ` · ${t('consumption.peakMarker')}` : ''}${variation !== null ? ` · ${t(`timeline.variation.${variation}`)}` : ''}`;
                return (
                  <td key={column} className="p-0">
                    <button
                      type="button"
                      onClick={() => onSelect(point.start)}
                      aria-label={label}
                      title={label}
                      aria-pressed={selected === point.start}
                      data-level={level ?? 'none'}
                      className={cn('heat-cell group flex min-h-16 w-full flex-col justify-between gap-0.5 px-1.5 pb-1.5 pt-2 text-start focus-ring sm:h-16 sm:gap-0 sm:px-2', point.isPeak && 'is-peak', variation !== null && 'is-unusual', selected === point.start && 'is-selected')}
                    >
                      {/* Phones show the day number only; the full date is in the label and the side panel. */}
                      <span className="flex items-baseline justify-between gap-1">
                        <span className="numeric whitespace-nowrap text-[0.6875rem] font-medium opacity-80">
                          <span className="sm:hidden">{dayNumber(fmt.dayMonth(point.start))}</span>
                          <span className="max-sm:hidden">{fmt.dayMonth(point.start)}</span>
                        </span>
                        {partial && <span className="whitespace-nowrap text-[0.625rem] font-medium max-sm:hidden">{t('heatmap.soFar')}</span>}
                      </span>
                      <span className="numeric text-[0.8125rem] font-semibold">{point.kwh === null ? '—' : fmt.number(point.kwh, 1, 1)}</span>
                      {/* On phones today's cell trades its bar for the "so far" note. */}
                      {partial && <span className="text-[0.625rem] font-medium leading-tight sm:hidden">{t('heatmap.soFar')}</span>}
                      <span aria-hidden="true" className={cn('heat-bar', partial && 'max-sm:hidden')}>
                        <span style={{ width: `${(share * 100).toFixed(1)}%` }} />
                      </span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function HourStrip({ series }: { readonly series: ConsumptionSeries }) {
  const { t, fmt } = useT();
  const [active, setActive] = useState<string | null>(null);
  const { min, max } = bounds(series.points);
  const activePoint = series.points.find((point) => point.start === active) ?? null;
  return (
    <div>
      <div className="grid grid-cols-12 gap-1 sm:grid-cols-24" role="list" aria-label={t('heatmap.hoursLabel')}>
        {series.points.map((point) => {
          const level = levelOf(point.kwh, min, max);
          const label = `${fmt.hour(point.start)} · ${point.kwh === null ? t('common.notYetMeasured') : t('unit.kwhValue', { value: fmt.number(point.kwh, 2) })}`;
          return (
            <button
              key={point.start}
              type="button"
              role="listitem"
              aria-label={label}
              title={label}
              data-level={level ?? 'none'}
              onPointerEnter={() => setActive(point.start)}
              onFocus={() => setActive(point.start)}
              onClick={() => setActive(point.start)}
              className={cn('heat-cell h-11 focus-ring', point.isPeak && 'is-peak', active === point.start && 'is-selected')}
            />
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-[0.6875rem] text-ink-subtle numeric">
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>23:00</span>
      </div>
      <p className="mt-2 min-h-5 text-[0.8125rem] text-ink-muted" aria-live="polite">
        {activePoint === null
          ? t('heatmap.hoverHint')
          : `${fmt.hour(activePoint.start)} · ${activePoint.kwh === null ? t('common.notYetMeasured') : t('unit.kwhValue', { value: fmt.number(activePoint.kwh, 2) })}${activePoint.isPeak ? ` · ${t('consumption.peakMarker')}` : ''}`}
      </p>
    </div>
  );
}
