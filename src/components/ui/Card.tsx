import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Section container in the open-canvas language.
 * - `open` (default): sits on the page canvas under a hairline rule; no box.
 * - `band`: soft borderless tonal surface (control rails, chart beds).
 * - `framed`: the bordered card, reserved for a self-contained interactive unit.
 */
export type CardVariant = 'open' | 'band' | 'framed';

interface CardProps {
  readonly children: ReactNode;
  readonly className?: string;
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  readonly icon?: LucideIcon;
  readonly actions?: ReactNode;
  readonly as?: 'section' | 'article' | 'div';
  readonly bodyClassName?: string;
  readonly variant?: CardVariant;
}

const ROOT: Record<CardVariant, string> = {
  open: 'section-rule',
  band: 'band',
  framed: 'card',
};
const HEADER: Record<CardVariant, string> = {
  open: 'pb-3',
  band: 'px-4 pt-4 sm:px-5',
  framed: 'hairline border-b px-4 py-3.5 sm:px-5',
};
const BODY: Record<CardVariant, string> = {
  open: '',
  band: 'p-4 sm:p-5',
  framed: 'p-4 sm:p-5',
};

export function Card({ children, className, title, description, icon: Icon, actions, as = 'section', bodyClassName, variant = 'open' }: CardProps) {
  const Tag = as;
  const hasHeader = title !== undefined || actions !== undefined;
  return (
    <Tag className={cn(ROOT[variant], 'min-w-0', className)}>
      {hasHeader && (
        <header className={cn('flex flex-wrap items-start justify-between gap-3', HEADER[variant])}>
          <div className="flex min-w-0 items-start gap-2">
            {Icon !== undefined && <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-subtle" strokeWidth={1.75} />}
            <div className="min-w-0">
              {typeof title === 'string' ? (
                <h2 className="text-[0.9375rem] font-semibold leading-snug text-ink">{title}</h2>
              ) : (
                title !== undefined && <div className="text-[0.9375rem] font-semibold leading-snug text-ink">{title}</div>
              )}
              {description !== undefined && <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-ink-muted">{description}</p>}
            </div>
          </div>
          {actions !== undefined && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn(BODY[variant], bodyClassName)}>{children}</div>
    </Tag>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  readonly title: string;
  readonly description?: string;
  readonly actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-[-0.02em] text-ink sm:text-[1.625rem] sm:leading-8">{title}</h1>
        {description !== undefined && <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-ink-muted">{description}</p>}
      </div>
      {actions !== undefined && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Editorial metric strip: metrics sit on the canvas between hairline rules. */
export function MetricStrip({
  children,
  className,
  label,
  as = 'div',
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly label?: string;
  readonly as?: 'div' | 'dl' | 'section';
}) {
  const Tag = as;
  return (
    <Tag aria-label={label} className={cn('metric-strip grid-cols-2 lg:grid-cols-4', className)}>
      {children}
    </Tag>
  );
}

interface MetricProps {
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly unit?: string;
  readonly hint?: ReactNode;
  readonly badge?: ReactNode;
  readonly icon?: LucideIcon;
  readonly className?: string;
}

/** One metric inside a MetricStrip (no frame of its own). */
export function Metric({ label, value, unit, hint, badge, icon: Icon, className }: MetricProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <p className="flex min-w-0 items-center gap-1.5 text-[0.8125rem] font-medium text-ink-muted">
          {Icon !== undefined && <Icon aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" strokeWidth={1.75} />}
          {label}
        </p>
        {badge}
      </div>
      <p className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="numeric text-[1.5rem] font-semibold leading-8 tracking-[-0.02em] text-ink sm:text-[1.625rem]">{value}</span>
        {unit !== undefined && <span className="text-sm font-medium text-ink-subtle">{unit}</span>}
      </p>
      {hint !== undefined && <div className="text-xs leading-relaxed text-ink-muted">{hint}</div>}
    </div>
  );
}
