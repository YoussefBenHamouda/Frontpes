import { useEffect, useId, useRef, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import type { ClientRequest, DemoUser } from '@/types';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { RequestStatusBadge } from '@/components/ui/Badges';

/** A request counts as an update once STEG has acted on it (status change or note). */
function isStegUpdate(request: ClientRequest): boolean {
  return request.status !== 'submitted' || request.supervisorNote !== null;
}

interface NotificationsMenuProps {
  readonly user: DemoUser;
  readonly onOpenRequest: (requestId: string) => void;
}

/**
 * Client notifications: STEG updates on the client's own assistance requests.
 * Read state lives for the session only (no new persisted data).
 */
export function NotificationsMenu({ user, onOpenRequest }: NotificationsMenuProps) {
  const { t, fmt } = useT();
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState(0);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const requests = useDataQuery(`requests:${user.id}`, (s) => s.listClientRequests({ clientUserId: user.id }));

  const updates = (requests.data ?? [])
    .filter(isStegUpdate)
    .slice()
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 6);
  const unread = updates.filter((request) => Date.parse(request.updatedAt) > seenAt).length;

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
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    setOpen((value) => {
      if (!value) setSeenAt(Date.now());
      return !value;
    });
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={unread > 0 ? t('notifications.labelUnread', { count: unread }) : t('notifications.label')}
        title={t('notifications.label')}
        onClick={toggle}
        className={cn(
          'relative inline-flex size-10 items-center justify-center rounded-lg border border-transparent text-ink-muted transition-colors',
          'hover:bg-surface-hover hover:text-ink focus-ring max-md:size-11',
          open && 'border-line bg-surface-hover text-ink',
        )}
      >
        <Bell aria-hidden="true" className="size-[1.125rem]" strokeWidth={1.75} />
        {unread > 0 && (
          <span aria-hidden="true" className="numeric absolute right-1.5 top-1.5 inline-flex min-w-4 items-center justify-center rounded-full border-2 border-surface bg-primary px-1 text-[0.625rem] font-semibold leading-3 text-primary-fg">
            {unread}
          </span>
        )}
      </button>

      {open && (
        <div id={menuId} role="dialog" aria-label={t('notifications.title')} className="card absolute right-0 top-full z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] animate-rise-in overflow-hidden shadow-raised">
          <div className="hairline flex items-center justify-between border-b px-4 py-3">
            <p className="text-sm font-semibold text-ink">{t('notifications.title')}</p>
            <p className="text-xs text-ink-subtle">{t('notifications.scope')}</p>
          </div>
          {updates.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
              <BellOff aria-hidden="true" className="size-5 text-ink-subtle" strokeWidth={1.75} />
              <p className="text-sm text-ink-muted">{t('notifications.empty')}</p>
            </div>
          ) : (
            <ul className="max-h-80 overflow-y-auto p-1.5">
              {updates.map((request) => (
                <li key={request.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenRequest(request.id);
                    }}
                    className="flex w-full flex-col gap-1.5 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-surface-hover focus-ring"
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-ink">{t(`requestCategory.${request.category}`)}</span>
                      <RequestStatusBadge status={request.status} />
                    </span>
                    {request.supervisorNote !== null && <span className="line-clamp-2 text-[0.8125rem] text-ink-muted">{request.supervisorNote}</span>}
                    <span className="numeric text-xs text-ink-subtle">
                      {request.id} · {fmt.relative(request.updatedAt, Date.now())}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
