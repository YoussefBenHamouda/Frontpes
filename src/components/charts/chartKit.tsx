/**
 * Shared Recharts styling. Colours are CSS variables from src/index.css, so
 * charts follow the light/dark theme without any hex values in components.
 */
import type { ReactNode } from 'react';

export const CHART_COLORS = {
  load: 'var(--chart-load)',
  capacity: 'var(--chart-capacity)',
  green: 'var(--chart-green)',
  surplus: 'var(--chart-surplus)',
  net: 'var(--chart-net)',
  grid: 'var(--chart-grid)',
  axis: 'var(--chart-axis)',
  cursor: 'var(--chart-cursor)',
  peak: 'var(--st-anomaly-fill)',
  previous: 'var(--chart-previous)',
  selection: 'var(--chart-selection)',
  simulated: 'var(--pv-simulated-ink)',
} as const;

export const AXIS_TICK = { fill: CHART_COLORS.axis, fontSize: 12 } as const;

/** Structural subset of Recharts' TooltipProps used by custom tooltips. */
export interface TooltipLikeProps {
  readonly active?: boolean;
  readonly payload?: ReadonlyArray<{ readonly payload?: unknown }>;
}

export function tooltipDatum<T>(props: TooltipLikeProps, guard: (value: unknown) => value is T): T | null {
  if (props.active !== true) return null;
  const first = props.payload?.[0]?.payload;
  return guard(first) ? first : null;
}

export function ChartTooltipCard({ title, children }: { readonly title: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="min-w-44 max-w-72 rounded-xl border border-line-subtle bg-surface-glass px-3 py-2.5 text-sm shadow-raised backdrop-blur-md">
      <p className="mb-1.5 font-semibold text-ink">{title}</p>
      <div className="space-y-1 text-ink-muted">{children}</div>
    </div>
  );
}

export function TooltipRow({ swatch, label, value }: { readonly swatch?: string; readonly label: string; readonly value: string }) {
  return (
    <p className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-1.5">
        {swatch !== undefined && <span aria-hidden="true" className="inline-block size-2.5 rounded-sm" style={{ backgroundColor: swatch }} />}
        {label}
      </span>
      <span className="font-semibold tabular-nums text-ink">{value}</span>
    </p>
  );
}

/** Screen-reader alternative for a chart: a compact data table. */
export function ChartDataTable({
  caption,
  headers,
  rows,
}: {
  readonly caption: string;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
}) {
  // Tables ignore width/overflow, so the visually-hidden wrapper must be a block element.
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
