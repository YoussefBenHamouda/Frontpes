import { ChevronRight, ClipboardList, Gauge, House, Leaf, Sun } from 'lucide-react';
import type { AreaAggregate, AreaNode, BreadcrumbItem, GridNode, GridSnapshot, NodeId, NodeStateCounts } from '@/types';
import { NODE_STATES } from '@/types';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { NodeStateBadge, ProvenanceBadge } from '@/components/ui/Badges';
import { NODE_STATE_SPEC } from '@/components/ui/tones';

export function GridBreadcrumbs({ path, onSelect }: { readonly path: readonly BreadcrumbItem[]; readonly onSelect: (nodeId: NodeId) => void }) {
  const { t } = useT();
  return (
    <nav aria-label={t('grid.breadcrumbAria')} className="min-w-0">
      <ol className="flex flex-wrap items-center gap-1 text-sm">
        {path.map((item, index) => {
          const last = index === path.length - 1;
          const name = item.level === 'country' ? t('grid.countryName') : item.name;
          return (
            <li key={item.nodeId} className="flex items-center gap-1">
              {index > 0 && <ChevronRight aria-hidden="true" className="size-4 text-ink-subtle" />}
              {last ? (
                <span aria-current="location" className="rounded-md px-2 py-1.5 font-semibold text-ink">
                  {name}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelect(item.nodeId)}
                  className="min-h-9 rounded-md px-2 font-medium text-primary hover:bg-primary-soft focus-ring max-md:min-h-11"
                >
                  {name}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function GridLegend({ counts }: { readonly counts: NodeStateCounts }) {
  const { t } = useT();
  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-subtle">{t('grid.legend')}</h3>
      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
        {NODE_STATES.map((state) => {
          const spec = NODE_STATE_SPEC[state];
          const Icon = spec.icon;
          return (
            <li key={state} className="flex items-start justify-between gap-2 rounded-lg px-1 py-1.5">
              <span className="flex min-w-0 items-start gap-2.5">
                <span data-tone={state} className="tone-solid tone-border mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full border-2">
                  <Icon aria-hidden="true" className="size-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{t(`nodeState.${state}`)}</span>
                  <span className="block text-xs leading-snug text-ink-subtle">{t(`nodeState.${state}.hint`)}</span>
                </span>
              </span>
              <span className="pt-0.5 text-sm font-semibold numeric text-ink">{counts[state]}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function GridStatsBar({ aggregate, name }: { readonly aggregate: AreaAggregate | undefined; readonly name: string }) {
  const { t, fmt } = useT();
  const items = [
    { icon: House, label: t('grid.stats.homes'), value: aggregate === undefined ? '—' : fmt.number(aggregate.houseCount, 0) },
    {
      icon: Gauge,
      label: t('grid.stats.load'),
      value:
        aggregate === undefined || aggregate.totalLoadKw === null
          ? '—'
          : `${t('unit.kwValue', { value: fmt.number(aggregate.totalLoadKw, 1) })}${aggregate.loadPct === null ? '' : ` · ${fmt.percent(aggregate.loadPct, 0)}`}`,
    },
    {
      icon: Leaf,
      label: t('grid.stats.green'),
      value: aggregate === undefined || aggregate.greenGenerationKw === null ? '—' : t('unit.kwValue', { value: fmt.number(aggregate.greenGenerationKw, 1) }),
    },
    { icon: Sun, label: t('grid.stats.exporting'), value: aggregate === undefined ? '—' : fmt.number(aggregate.exportingHouses, 0) },
    { icon: ClipboardList, label: t('grid.stats.openIncidents'), value: aggregate === undefined ? '—' : fmt.number(aggregate.openIncidents, 0) },
  ];
  return (
    <section aria-label={t('grid.stats.aria', { name })} className="card px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="min-w-0">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                  <Icon aria-hidden="true" className="size-3.5" />
                  {item.label}
                </dt>
                <dd className="mt-0.5 break-words text-base font-semibold numeric text-ink">{item.value}</dd>
              </div>
            );
          })}
        </dl>
        {aggregate !== undefined && <ProvenanceBadge provenance={aggregate.provenance} />}
      </div>
    </section>
  );
}

export function GridListView({
  focus,
  snapshot,
  onDrill,
  onOpenHouse,
}: {
  readonly focus: AreaNode;
  readonly snapshot: GridSnapshot;
  readonly onDrill: (nodeId: NodeId) => void;
  readonly onOpenHouse: (nodeId: NodeId) => void;
}) {
  const { t, fmt, place } = useT();
  const children = focus.childIds.map((id) => snapshot.nodes[id]).filter((node): node is GridNode => node !== undefined);
  return (
    <ul className="divide-y divide-line-subtle" aria-label={t('grid.listAria')}>
      {children.map((node) => (
        <li key={node.id}>
          <button
            type="button"
            onClick={() => (node.level === 'house' ? onOpenHouse(node.id) : onDrill(node.id))}
            className="flex min-h-14 w-full items-center gap-3 px-2 py-3 text-left transition-colors hover:bg-surface-muted focus-ring"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-ink">{place(node.name)}</span>
              <span className="block truncate text-xs text-ink-muted">
                {node.level === 'house'
                  ? node.telemetry.activePowerKw === null
                    ? t('common.noData')
                    : t('unit.kwValue', { value: fmt.number(node.telemetry.activePowerKw, 2) })
                  : t('grid.homesCount', { count: node.houseCount })}
              </span>
            </span>
            <NodeStateBadge state={node.state} />
            <ChevronRight aria-hidden="true" className={cn('size-4 shrink-0 text-ink-subtle')} />
          </button>
        </li>
      ))}
    </ul>
  );
}
