import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, LogOut, RotateCcw } from 'lucide-react';
import type { DemoUser } from '@/types';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { useDemoStore } from '@/store/useDemoStore';

interface RoleSwitcherProps {
  readonly currentUser: DemoUser;
  readonly onRequestReset: () => void;
}

export function RoleSwitcher({ currentUser, onRequestReset }: RoleSwitcherProps) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const signIn = useDemoStore((state) => state.signIn);
  const signOut = useDemoStore((state) => state.signOut);
  const users = useDataQuery('demo-users', (service) => service.listDemoUsers());

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current !== null && event.target instanceof Node && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    const first = rootRef.current?.querySelector<HTMLElement>('[role="menuitemradio"], [role="menuitem"]');
    first?.focus();
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = (action: () => void) => {
    setOpen(false);
    action();
    buttonRef.current?.focus();
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-10 items-center gap-2 rounded-lg border border-line bg-surface py-1 pl-1 pr-2 text-left transition-colors hover:border-line-strong focus-ring max-md:min-h-11"
      >
        <span aria-hidden="true" className="inline-flex size-8 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
          {currentUser.initials}
        </span>
        <span className="hidden min-w-0 leading-tight xl:block">
          <span className="block max-w-36 truncate text-sm font-semibold text-ink">{currentUser.fullName}</span>
          <span className="block text-xs text-ink-muted">{t(`role.${currentUser.role}`)}</span>
        </span>
        <span className="sr-only xl:hidden">{t('shell.switchRole')}</span>
        <ChevronDown aria-hidden="true" className="size-4 text-ink-subtle" />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={t('shell.switchRole')}
          className="card absolute right-0 top-full z-40 mt-2 w-72 animate-rise-in overflow-hidden p-1.5 shadow-raised"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            const items = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"], [role="menuitem"]') ?? []);
            const index = items.findIndex((item) => item === document.activeElement);
            const next = items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
            next?.focus();
          }}
        >
          <div className="flex items-center justify-between gap-2 px-2.5 pb-1 pt-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">{t('shell.demoAccounts')}</p>
            <span data-tone="simulated" className="tone-badge" title={t('shell.demoBadgeHint')}>
              {t('shell.demoBadge')}
            </span>
          </div>
          {(users.data ?? []).map((user) => {
            const active = user.id === currentUser.id;
            return (
              <button
                key={user.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => choose(() => signIn(user.id))}
                className={cn(
                  'flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors focus-ring',
                  active ? 'bg-primary-soft' : 'hover:bg-surface-muted',
                )}
              >
                <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-muted text-xs font-semibold text-ink">
                  {user.initials}
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate text-sm font-semibold text-ink">{user.fullName}</span>
                  <span className="block text-xs text-ink-muted">{t(`role.${user.role}`)}</span>
                </span>
                {active && <Check aria-hidden="true" className="size-4 text-primary" />}
              </button>
            );
          })}
          <div className="my-1.5 border-t border-line" />
          <button
            type="button"
            role="menuitem"
            onClick={() => choose(onRequestReset)}
            className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-ink transition-colors hover:bg-surface-muted focus-ring"
          >
            <RotateCcw aria-hidden="true" className="size-4 text-ink-muted" />
            {t('shell.resetDemo')}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => choose(signOut)}
            className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-ink transition-colors hover:bg-surface-muted focus-ring"
          >
            <LogOut aria-hidden="true" className="size-4 text-ink-muted" />
            {t('shell.signOut')}
          </button>
        </div>
      )}
    </div>
  );
}
