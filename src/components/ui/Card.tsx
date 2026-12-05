import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

interface CardProps {
  readonly children: ReactNode;
  readonly className?: string;
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  readonly icon?: LucideIcon;
  readonly actions?: ReactNode;
  readonly as?: 'section' | 'article' | 'div';
  readonly bodyClassName?: string;
}

export function Card({ children, className, title, description, icon: Icon, actions, as = 'section', bodyClassName }: CardProps) {
  const Tag = as;
  const hasHeader = title !== undefined || actions !== undefined;
  return (
    <Tag className={cn('card min-w-0', className)}>
      {hasHeader && (
        <header className="hairline flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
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
      <div className={cn('p-4 sm:p-5', bodyClassName)}>{children}</div>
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

interface KpiTileProps {
  readonly label: string;
  readonly value: string | null;
  readonly unit?: string;
  readonly hint?: ReactNode;
  readonly badge?: ReactNode;
  readonly icon?: LucideIcon;
  readonly emptyLabel: string;
  /** Render without the card frame (when nested inside another card). */
  readonly bare?: boolean;
}

export function KpiTile({ label, value, unit, hint, badge, icon: Icon, emptyLabel, bare = false }: KpiTileProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2 p-4', !bare && 'card', bare && 'sm:px-6 sm:py-5')}>
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-ink-muted">
          {Icon !== undefined && <Icon aria-hidden="true" className="size-4 text-ink-subtle" strokeWidth={1.75} />}
          {label}
        </p>
        {badge}
      </div>
      {value === null ? (
        <p className="text-sm text-ink-subtle">{emptyLabel}</p>
      ) : (
        <p className="flex items-baseline gap-1.5">
          <span className="numeric text-[1.625rem] font-semibold leading-8 tracking-[-0.02em] text-ink">{value}</span>
          {unit !== undefined && <span className="text-sm font-medium text-ink-subtle">{unit}</span>}
        </p>
      )}
      {hint !== undefined && <div className="text-xs text-ink-muted">{hint}</div>}
    </div>
  );
}
