import { useState, type ReactNode } from 'react';
import { CircleAlert, FlaskConical, RotateCcw, X, Zap } from 'lucide-react';
import type { DemoUser } from '@/types';
import type { AppSection } from '@/app/navigation';
import { NAV_BY_ROLE } from '@/app/navigation';
import { useMutation } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { useDemoStore } from '@/store/useDemoStore';
import { selectPushToast, selectToasts, useToastStore } from '@/store/useToastStore';
import { IconButton } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Overlays';
import { LanguageToggle, ThemeToggle } from './Preferences';
import { NotificationsMenu } from './NotificationsMenu';
import { RoleSwitcher } from './RoleSwitcher';

interface AppShellProps {
  readonly user: DemoUser;
  readonly section: AppSection;
  readonly onNavigate: (section: AppSection, param?: string | null) => void;
  readonly children: ReactNode;
}

function Toasts() {
  const { t } = useT();
  const toasts = useToastStore(selectToasts);
  const dismiss = useToastStore((state) => state.dismiss);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-[70] flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end md:px-6">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          data-tone={toast.tone}
          role="status"
          className="tone-border pointer-events-auto flex w-full max-w-sm animate-rise-in items-start gap-2 rounded-xl border bg-surface px-3.5 py-3 text-sm text-ink shadow-raised"
        >
          <span className="tone-dot mt-1.5" aria-hidden="true" />
          <p className="min-w-0 flex-1">{toast.message}</p>
          <button
            type="button"
            onClick={() => dismiss(toast.id)}
            aria-label={t('common.dismiss')}
            className="-m-1 inline-flex size-8 items-center justify-center rounded-md text-ink-subtle hover:text-ink focus-ring"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function AppShell({ user, section, onNavigate, children }: AppShellProps) {
  const { t } = useT();
  const [confirmReset, setConfirmReset] = useState(false);
  const storageWarning = useDemoStore((state) => state.storageWarning);
  const pushToast = useToastStore(selectPushToast);
  const reset = useMutation((service, actor: DemoUser['id']) => service.resetDemoData(actor));
  const nav = NAV_BY_ROLE[user.role];
  const fullBleed = section === 'grid';

  const doReset = async () => {
    await reset.run(user.id);
    setConfirmReset(false);
    pushToast(t('shell.resetDone'));
  };

  return (
    <div className="app-ambient flex min-h-dvh flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[80] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-raised"
      >
        {t('shell.skipToContent')}
      </a>
      <header className="sticky top-0 z-30 border-b border-line-subtle bg-canvas/85 backdrop-blur supports-[backdrop-filter]:bg-canvas/75">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="login-mark" aria-hidden="true">
              <Zap className="size-[1.05rem]" strokeWidth={2.5} />
            </span>
            <div className="hidden leading-tight xs:block">
              <p className="text-[0.95rem] font-semibold text-ink">{t('app.name')}</p>
              <p className="text-xs text-ink-muted">{t(`role.${user.role}`)}</p>
            </div>
          </div>

          <nav aria-label={t('shell.mainNavigation')} className="ms-4 hidden min-w-0 flex-1 md:block">
            <ul className="flex items-center gap-1 overflow-x-auto scrollbar-none">
              {nav.map((item) => {
                const active = item.section === section;
                const Icon = item.icon;
                return (
                  <li key={item.section} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => onNavigate(item.section)}
                      aria-current={active ? 'page' : undefined}
                      title={t(item.labelKey)}
                      className={cn(
                        'flex min-h-10 min-w-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-sm font-medium transition-colors focus-ring xl:px-3',
                        active ? 'bg-primary-soft text-primary' : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                      )}
                    >
                      <Icon aria-hidden="true" className="size-4 shrink-0" />
                      <span className="sr-only xl:not-sr-only">{t(item.labelKey)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="ms-auto flex items-center gap-1.5 sm:gap-2">
            <span
              data-tone="simulated"
              className="tone-badge hidden 2xl:inline-flex"
              title={t('shell.demoBadgeHint')}
            >
              <FlaskConical aria-hidden="true" className="size-3.5" />
              {t('shell.demoBadge')}
            </span>
            <LanguageToggle />
            <ThemeToggle />
            {user.role === 'client' && <NotificationsMenu user={user} onOpenRequest={(id) => onNavigate('assistance', id)} />}
            {user.role !== 'client' && (
              <IconButton label={t('shell.resetDemo')} icon={RotateCcw} onClick={() => setConfirmReset(true)} className="hidden xl:inline-flex" />
            )}
            <RoleSwitcher currentUser={user} onRequestReset={() => setConfirmReset(true)} />
          </div>
        </div>
      </header>

      {storageWarning && (
        <div data-tone="ai_anomaly" className="tone-soft border-b border-line">
          <p className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-2 text-sm sm:px-6">
            <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
            {t('shell.storageWarning')}
          </p>
        </div>
      )}

      <main
        id="main-content"
        tabIndex={-1}
        className={cn(
          'w-full flex-1 outline-none',
          // The Grid Map page is full-bleed: its 3D canvas fills the viewport edge to edge.
          fullBleed ? 'relative flex flex-col pb-[4.25rem] md:pb-0' : 'mx-auto max-w-7xl px-4 pb-28 pt-5 sm:px-6 md:pb-12 md:pt-7',
        )}
      >
        {children}
      </main>

      <nav
        aria-label={t('shell.mainNavigation')}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line-subtle bg-surface/95 backdrop-blur pb-safe md:hidden"
      >
        <ul className="mx-auto flex max-w-lg items-stretch justify-around px-1 pt-1">
          {nav.map((item) => {
            const active = item.section === section;
            const Icon = item.icon;
            return (
              <li key={item.section} className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onNavigate(item.section)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[0.7rem] font-medium transition-colors focus-ring',
                    active ? 'text-primary' : 'text-ink-muted',
                  )}
                >
                  <span className={cn('inline-flex h-7 w-12 items-center justify-center rounded-full', active && 'bg-primary-soft')}>
                    <Icon aria-hidden="true" className="size-5" />
                  </span>
                  <span className="line-clamp-2 max-w-full break-words text-center leading-[1.15]">{t(item.labelKey)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <Toasts />

      <ConfirmDialog
        open={confirmReset}
        title={t('shell.resetConfirmTitle')}
        description={t('shell.resetConfirmBody')}
        confirmLabel={t('shell.resetConfirmAction')}
        tone="danger"
        busy={reset.pending}
        onConfirm={() => void doReset()}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}
