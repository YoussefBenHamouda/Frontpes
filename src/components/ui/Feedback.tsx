import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { CircleAlert, Inbox, Info, RotateCcw } from 'lucide-react';
import type { QueryError } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { Button } from './Button';

export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  className,
}: {
  readonly title: string;
  readonly description?: string;
  readonly icon?: LucideIcon;
  readonly action?: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-4 py-10 text-center', className)}>
      <span className="inline-flex size-11 items-center justify-center rounded-full bg-surface-muted text-ink-subtle">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <p className="font-semibold text-ink">{title}</p>
      {description !== undefined && <p className="max-w-sm text-sm text-ink-muted">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { readonly error: QueryError; readonly onRetry?: () => void; readonly className?: string }) {
  const { t } = useT();
  const key = error.code === 'not_implemented' ? 'error.notImplemented' : error.code === 'not_found' ? 'error.notFound' : 'error.generic';
  return (
    <div role="alert" className={cn('flex flex-col items-center gap-2 px-4 py-10 text-center', className)}>
      <span data-tone="confirmed_fault" className="tone-soft inline-flex size-11 items-center justify-center rounded-full">
        <CircleAlert aria-hidden="true" className="size-5" />
      </span>
      <p className="font-semibold text-ink">{t(key)}</p>
      <p className="max-w-md break-words text-xs text-ink-subtle">{error.message}</p>
      {onRetry !== undefined && (
        <Button size="sm" icon={RotateCcw} onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}

export function LoadingBlock({ lines = 3, className }: { readonly lines?: number; readonly className?: string }) {
  const { t } = useT();
  return (
    <div className={cn('space-y-3', className)} aria-busy="true" aria-live="polite">
      <span className="sr-only">{t('common.loading')}</span>
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} className="skeleton h-4" style={{ width: `${(100 - index * 14).toString()}%` }} />
      ))}
    </div>
  );
}

/**
 * Page-shaped skeleton for lazy routes: title, lead, a KPI row and a main block, sized like a typical
 * page so the content swap moves the layout as little as possible. `fullBleed` fills the Grid Map viewport.
 */
export function PageSkeleton({ fullBleed = false }: { readonly fullBleed?: boolean }) {
  const { t } = useT();
  if (fullBleed) {
    return (
      <div className="skeleton min-h-[calc(100dvh-4rem)] flex-1 rounded-none" aria-busy="true" aria-live="polite">
        <span className="sr-only">{t('common.loading')}</span>
      </div>
    );
  }
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">{t('common.loading')}</span>
      <div className="space-y-3">
        <div className="skeleton h-8 w-1/3 min-w-40" />
        <div className="skeleton h-4 w-2/3 max-w-xl" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <div key={index} className="skeleton h-24 rounded-xl" />
        ))}
      </div>
      <div className="skeleton h-72 rounded-xl" />
    </div>
  );
}

/** Renders loading / error / content for a query result in one place. */
export function QueryBoundary<T>({
  query,
  children,
  loadingLines,
}: {
  readonly query: { readonly data: T | undefined; readonly error: QueryError | null; readonly isLoading: boolean; refetch(): void };
  readonly children: (data: T) => ReactNode;
  readonly loadingLines?: number;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error !== null) return <ErrorState error={query.error} onRetry={query.refetch} />;
  return <LoadingBlock lines={loadingLines} />;
}

export function InlineAlert({
  tone = 'primary',
  icon: Icon = Info,
  children,
  className,
}: {
  readonly tone?: 'primary' | 'ai_anomaly' | 'confirmed_fault' | 'normal' | 'simulated' | 'estimated';
  readonly icon?: LucideIcon;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div data-tone={tone} className={cn('tone-soft tone-border flex items-start gap-2.5 rounded-e-lg border-s-2 px-3.5 py-2.5 text-sm', className)}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
