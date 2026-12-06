import { useEffect, useState } from 'react';
import { ArrowRight, Cpu, FlaskConical, House, KeyRound, Network, Zap, type LucideIcon } from 'lucide-react';
import type { DemoUser, DemoUserId, Role } from '@/types';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { useDemoStore } from '@/store/useDemoStore';
import { ToneBadge } from '@/components/ui/Badges';
import { QueryBoundary } from '@/components/ui/Feedback';
import { LanguageToggle, ThemeToggle } from './Preferences';
import { LoginStage } from './LoginStage';
import { RoleAvatar } from './RoleAvatar';

const ROLE_ICON: Readonly<Record<Role, LucideIcon>> = {
  client: House,
  supervisor: Network,
  admin: Cpu,
};

interface RoleCardProps {
  readonly user: DemoUser;
  readonly shortcut: string;
  readonly onSelect: () => void;
  readonly onHighlight: (role: Role | null) => void;
}

function RoleCard({ user, shortcut, onSelect, onHighlight }: RoleCardProps) {
  const { t } = useT();
  const Icon = ROLE_ICON[user.role];
  return (
    <li>
      <button
        type="button"
        data-role={user.role}
        onClick={onSelect}
        onPointerEnter={() => onHighlight(user.role)}
        onPointerLeave={() => onHighlight(null)}
        onFocus={() => onHighlight(user.role)}
        onBlur={() => onHighlight(null)}
        className="login-role group focus-ring"
      >
        <span aria-hidden="true" className="role-orb">
          <RoleAvatar role={user.role} />
          <span className="role-orb-badge">
            <Icon className="size-3" strokeWidth={2.25} />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold tracking-[-0.01em] text-ink">{user.fullName}</span>
            <span className="role-ink text-[0.8125rem] font-medium">{t(`role.${user.role}`)}</span>
          </span>
          <span className="mt-0.5 block text-[0.8125rem] leading-relaxed text-ink-muted">{t(`login.roleDescription.${user.role}`)}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2.5">
          <kbd aria-hidden="true" className="login-kbd max-md:hidden" title={t('login.shortcut', { key: shortcut })}>
            {shortcut}
          </kbd>
          <span aria-hidden="true" className="role-go">
            <ArrowRight className="size-4 rtl:-scale-x-100" strokeWidth={2} />
          </span>
        </span>
        <span className="sr-only">{t('login.continueAs', { name: user.fullName })}</span>
      </button>
    </li>
  );
}

function RoleList({ users, onHighlight }: { readonly users: readonly DemoUser[]; readonly onHighlight: (role: Role | null) => void }) {
  const signIn = useDemoStore((state) => state.signIn);

  // Number keys 1–3 open the matching demo profile (ignored while typing or with modifiers).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      const index = Number.parseInt(event.key, 10) - 1;
      const user = Number.isNaN(index) ? undefined : users[index];
      if (user !== undefined) {
        event.preventDefault();
        signIn(user.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [users, signIn]);

  const select = (id: DemoUserId) => signIn(id);

  return (
    <ul className="space-y-2.5 short:space-y-2">
      {users.map((user, index) => (
        <RoleCard
          key={user.id}
          user={user}
          shortcut={String(index + 1)}
          onSelect={() => select(user.id)}
          onHighlight={onHighlight}
        />
      ))}
    </ul>
  );
}

export function LoginScreen() {
  const { t } = useT();
  const users = useDataQuery('demo-users', (service) => service.listDemoUsers());
  const [highlight, setHighlight] = useState<Role | null>(null);

  return (
    <div className="login-shell">
      <main className="login-panel">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="login-mark" aria-hidden="true">
              <Zap className="size-[1.05rem]" strokeWidth={2.5} />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="text-[0.95rem] font-semibold tracking-[-0.01em] text-ink">{t('app.name')}</p>
              <p className="truncate text-xs text-ink-muted">{t('app.byline')}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </header>

        <div className="flex flex-1 flex-col justify-center py-8 lg:py-6 short:py-3">
          <div className="animate-rise-in">
            <h1 className="max-w-[30rem] text-[2.125rem] font-semibold leading-[1.06] tracking-[-0.035em] text-ink sm:text-[2.625rem] short:text-[2.25rem]">
              {t('login.headline')}
            </h1>
            <p className="mt-4 short:mt-3 max-w-[28rem] text-[0.9375rem] leading-relaxed text-ink-muted">{t('login.subheadline')}</p>
          </div>

          <section aria-labelledby="login-demo-title" className="mt-8 short:mt-5 animate-rise-in [animation-delay:80ms]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="login-demo-title" className="text-sm font-semibold text-ink">
                  {t('login.title')}
                </h2>
                <p className="mt-0.5 text-[0.8125rem] text-ink-muted">{t('login.description')}</p>
              </div>
              <ToneBadge tone="simulated" icon={FlaskConical} title={t('shell.demoBadgeHint')}>
                {t('shell.demoBadge')}
              </ToneBadge>
            </div>
            <QueryBoundary query={users}>{(list) => <RoleList users={list} onHighlight={setHighlight} />}</QueryBoundary>
            <p className="mt-3 text-xs text-ink-subtle">{t('login.noPasswordNote')}</p>
          </section>

          <section aria-labelledby="login-auth-title" className="login-auth mt-6 short:mt-4 animate-rise-in [animation-delay:160ms]">
            <KeyRound aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-subtle" strokeWidth={1.75} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 id="login-auth-title" className="text-sm font-semibold text-ink">
                  {t('login.realAuth.title')}
                </h2>
                <ToneBadge tone="neutral">{t('login.realAuth.status')}</ToneBadge>
              </div>
              <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-muted">{t('login.realAuth.body')}</p>
            </div>
          </section>
        </div>

        <footer className="flex items-start gap-2 text-xs text-ink-subtle">
          <FlaskConical aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          {t('login.demoNotice')}
        </footer>
      </main>

      <LoginStage active={highlight} />
    </div>
  );
}
