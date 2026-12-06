import { useState } from 'react';
import { ScrollText, Search } from 'lucide-react';
import type { AuditAction, AuditLogEntry, Role } from '@/types';
import { AUDIT_ACTIONS, ROLES } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useT } from '@/i18n/useT';
import { PageHeader } from '@/components/ui/Card';
import { EmptyState, QueryBoundary } from '@/components/ui/Feedback';
import { Segmented, Select, TextInput } from '@/components/ui/Form';

type RoleFilter = Role | 'all';
type ActionFilter = AuditAction | 'all';

function Target({ entry }: { readonly entry: AuditLogEntry }) {
  const { t } = useT();
  return (
    <span>
      <span className="text-ink-muted">{t(`auditTarget.${entry.targetType}`)}</span>
      {entry.targetId !== null && <span className="ms-1 font-medium text-ink">{entry.targetId}</span>}
    </span>
  );
}

export function AuditPage(_props: PageProps) {
  const { t, fmt } = useT();
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<RoleFilter>('all');
  const [action, setAction] = useState<ActionFilter>('all');
  const debouncedQuery = useDebouncedValue(query, 200);
  const logs = useDataQuery(`audit:${debouncedQuery}:${role}:${action}`, (s) =>
    s.listAuditLogs({
      query: debouncedQuery,
      ...(role === 'all' ? {} : { roles: [role] }),
      ...(action === 'all' ? {} : { actions: [action] }),
    }),
  );

  return (
    <div className="space-y-8">
      <PageHeader title={t('audit.title')} description={t('audit.description')} />
      <section aria-label={t('audit.title')} className="min-w-0">
        <div className="band flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
            <TextInput value={query} onChange={setQuery} type="search" ariaLabel={t('audit.search')} placeholder={t('audit.search')} className="ps-9" />
          </div>
          <Segmented
            ariaLabel={t('audit.roleFilter')}
            value={role}
            onChange={setRole}
            options={[{ value: 'all' as const, label: t('audit.allRoles') }, ...ROLES.map((value) => ({ value, label: t(`role.${value}`) }))]}
          />
          <Select
            id="audit-action-filter"
            ariaLabel={t('audit.actionFilter')}
            value={action}
            onChange={setAction}
            className="lg:w-64"
            options={[{ value: 'all' as const, label: t('audit.allActions') }, ...AUDIT_ACTIONS.map((value) => ({ value, label: t(`auditAction.${value}`) }))]}
          />
        </div>
        <QueryBoundary query={logs} loadingLines={8}>
          {(entries) =>
            entries.length === 0 ? (
              <EmptyState icon={ScrollText} title={t('audit.emptyTitle')} description={t('audit.emptyBody')} />
            ) : (
              <>
                <p className="px-1 pb-1 pt-5 text-xs text-ink-muted" aria-live="polite">
                  {t('audit.count', { count: entries.length })}
                </p>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-start text-sm">
                    <caption className="sr-only">{t('audit.title')}</caption>
                    <thead>
                      <tr className="border-b border-line-subtle text-xs uppercase tracking-wide text-ink-subtle">
                        <th scope="col" className="px-2 py-3 font-semibold">{t('audit.col.timestamp')}</th>
                        <th scope="col" className="px-3 py-3 font-semibold">{t('audit.col.actor')}</th>
                        <th scope="col" className="px-3 py-3 font-semibold">{t('audit.col.action')}</th>
                        <th scope="col" className="px-3 py-3 font-semibold">{t('audit.col.target')}</th>
                        <th scope="col" className="px-2 py-3 font-semibold">{t('audit.col.comment')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle">
                      {entries.map((entry) => (
                        <tr key={entry.id} className="align-top transition-colors hover:bg-surface/70">
                          <td className="whitespace-nowrap px-2 py-3 numeric text-ink-muted">
                            <time dateTime={entry.timestamp}>{fmt.dateTime(entry.timestamp)}</time>
                          </td>
                          <td className="px-3 py-3">
                            <span className="block font-medium text-ink">{entry.actorName}</span>
                            <span className="block text-xs text-ink-muted">{t(`role.${entry.actorRole}`)}</span>
                          </td>
                          <td className="px-3 py-3 text-ink">{t(`auditAction.${entry.action}`)}</td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <Target entry={entry} />
                          </td>
                          <td className="max-w-md px-2 py-3 text-ink">{entry.comment ?? <span className="text-ink-subtle">—</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="row-list md:hidden">
                  {entries.map((entry) => (
                    <li key={entry.id} className="px-1 py-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <p className="font-medium text-ink">{t(`auditAction.${entry.action}`)}</p>
                        <time dateTime={entry.timestamp} className="shrink-0 text-xs numeric text-ink-muted">
                          {fmt.dateTime(entry.timestamp)}
                        </time>
                      </div>
                      <p className="mt-0.5 text-sm text-ink-muted">
                        {entry.actorName} · {t(`role.${entry.actorRole}`)}
                      </p>
                      <p className="mt-1 text-sm">
                        <Target entry={entry} />
                      </p>
                      {entry.comment !== null && <p className="mt-1.5 break-words border-s-2 border-line ps-2.5 text-sm text-ink">{entry.comment}</p>}
                    </li>
                  ))}
                </ul>
              </>
            )
          }
        </QueryBoundary>
      </section>
    </div>
  );
}
