import { ArrowRight, FlaskConical, Zap } from 'lucide-react';
import type { DemoUser } from '@/types';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { useDemoStore } from '@/store/useDemoStore';
import { QueryBoundary } from '@/components/ui/Feedback';
import { LanguageToggle, ThemeToggle } from './Preferences';

function AccountCard({ user, onSelect }: { readonly user: DemoUser; readonly onSelect: () => void }) {
  const { t } = useT();
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className="card group flex w-full items-center gap-4 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-raised focus-ring sm:p-5"
      >
        <span
          aria-hidden="true"
          className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-base font-semibold text-primary"
        >
          {user.initials}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-ink">{user.fullName}</span>
          <span className="block text-sm font-medium text-primary">{t(`role.${user.role}`)}</span>
          <span className="mt-0.5 block text-sm text-ink-muted">{t(`login.roleDescription.${user.role}`)}</span>
        </span>
        <ArrowRight aria-hidden="true" className="size-5 shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
        <span className="sr-only">{t('login.continueAs', { name: user.fullName })}</span>
      </button>
    </li>
  );
}

export function LoginScreen() {
  const { t } = useT();
  const signIn = useDemoStore((state) => state.signIn);
  const users = useDataQuery('demo-users', (service) => service.listDemoUsers());

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <aside className="relative flex flex-col justify-between gap-8 bg-primary px-6 py-8 text-primary-fg sm:px-10 lg:w-[44%] lg:py-12">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-mint text-brand-forest">
            <Zap aria-hidden="true" className="size-5" strokeWidth={2.5} />
          </span>
          <div>
            <p className="text-lg font-semibold leading-tight">{t('app.name')}</p>
            <p className="text-sm opacity-80">{t('app.byline')}</p>
          </div>
        </div>
        <div className="max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{t('login.headline')}</h1>
          <p className="mt-4 text-base leading-relaxed opacity-85">{t('login.subheadline')}</p>
        </div>
        <p className="flex max-w-md items-start gap-2 text-sm opacity-80">
          <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t('login.demoNotice')}
        </p>
      </aside>

      <main className="flex flex-1 flex-col px-5 py-6 sm:px-10 lg:py-12">
        <div className="flex justify-end gap-2">
          <LanguageToggle />
          <ThemeToggle />
        </div>
        <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center py-8">
          <h2 className="text-2xl font-semibold tracking-tight text-ink">{t('login.title')}</h2>
          <p className="mt-1.5 text-sm text-ink-muted">{t('login.description')}</p>
          <div className="mt-6">
            <QueryBoundary query={users}>
              {(list) => (
                <ul className="space-y-3">
                  {list.map((user) => (
                    <AccountCard key={user.id} user={user} onSelect={() => signIn(user.id)} />
                  ))}
                </ul>
              )}
            </QueryBoundary>
          </div>
          <p className="mt-6 text-xs text-ink-subtle">{t('login.noPasswordNote')}</p>
        </div>
      </main>
    </div>
  );
}
