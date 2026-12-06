import { Component, type ErrorInfo, type ReactNode } from 'react';
import { CircleAlert, RefreshCw, RotateCcw } from 'lucide-react';
import { useT } from '@/i18n/useT';
import { Button } from './Button';

/** Lazy-chunk failures (offline, stale deploy). React caches a rejected `lazy()` import, so only a reload recovers. */
export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'ChunkLoadError' ||
    /dynamically imported module|Importing a module script failed|Loading chunk|Failed to fetch/i.test(error.message)
  );
}

function ErrorFallback({ error, onReset, fullPage }: { readonly error: unknown; readonly onReset: () => void; readonly fullPage: boolean }) {
  const { t } = useT();
  const chunk = isChunkLoadError(error);
  const reload = () => window.location.reload();
  return (
    <div role="alert" className={fullPage ? 'flex min-h-screen items-center justify-center bg-canvas p-6' : 'flex justify-center p-6'}>
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <span data-tone="confirmed_fault" className="tone-soft inline-flex size-12 items-center justify-center rounded-full">
          <CircleAlert aria-hidden="true" className="size-6" />
        </span>
        <h2 className="text-lg font-semibold text-ink">{t('error.boundary.title')}</h2>
        <p className="text-sm text-ink-muted">{t(chunk ? 'error.boundary.chunk' : 'error.boundary.body')}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button icon={RotateCcw} onClick={chunk ? reload : onReset}>
            {t('common.retry')}
          </Button>
          <Button variant="secondary" icon={RefreshCw} onClick={reload}>
            {t('error.boundary.reload')}
          </Button>
        </div>
      </div>
    </div>
  );
}

interface Props {
  readonly children: ReactNode;
  /** Render a full-screen fallback (root boundary) instead of an in-page one. */
  readonly fullPage?: boolean;
}

interface State {
  readonly error: unknown;
  readonly failed: boolean;
}

/** Catches render and lazy-chunk errors below it. Key it by route so navigating away clears it. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, failed: false };

  static getDerivedStateFromError(error: unknown): State {
    return { error, failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('ErrorBoundary caught', error, info.componentStack);
  }

  private readonly reset = (): void => {
    this.setState({ error: null, failed: false });
  };

  override render(): ReactNode {
    if (this.state.failed) return <ErrorFallback error={this.state.error} onReset={this.reset} fullPage={this.props.fullPage === true} />;
    return this.props.children;
  }
}
