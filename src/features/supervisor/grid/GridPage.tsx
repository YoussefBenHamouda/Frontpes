import { useEffect, useMemo, useRef, useState } from 'react';
import { List, Network } from 'lucide-react';
import type { AreaNode, BreadcrumbItem, GridNode, GridSnapshot, NodeId, NodeSearchResult } from '@/types';
import type { PageProps } from '@/App';
import { useDataQuery } from '@/hooks/useDataQuery';
import { MOBILE_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { useT } from '@/i18n/useT';
import { Card, PageHeader } from '@/components/ui/Card';
import { QueryBoundary } from '@/components/ui/Feedback';
import { Segmented } from '@/components/ui/Form';
import { GraphCanvas } from './GraphCanvas';
import { GridBreadcrumbs, GridLegend, GridListView, GridStatsBar } from './GridPanels';
import { GridSearch } from './GridSearch';
import { HouseDrawer } from './HouseDrawer';

type ViewMode = 'graph' | 'list';

function pathTo(snapshot: GridSnapshot, nodeId: NodeId): BreadcrumbItem[] {
  const path: BreadcrumbItem[] = [];
  let cursor: GridNode | undefined = snapshot.nodes[nodeId];
  while (cursor !== undefined) {
    path.unshift({ nodeId: cursor.id, name: cursor.name, level: cursor.level });
    cursor = cursor.parentId === null ? undefined : snapshot.nodes[cursor.parentId];
  }
  return path;
}

/** Area to show for a requested node: the node itself, or a house's neighbourhood. */
function areaFor(snapshot: GridSnapshot, nodeId: NodeId | null): AreaNode | undefined {
  const node = nodeId === null ? undefined : snapshot.nodes[nodeId];
  if (node === undefined) return undefined;
  if (node.level !== 'house') return node;
  const parent = node.parentId === null ? undefined : snapshot.nodes[node.parentId];
  return parent !== undefined && parent.level !== 'house' ? parent : undefined;
}

export function GridPage({ navigate, focusParam }: PageProps & { readonly focusParam: string | null }) {
  const { t } = useT();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const snapshotQuery = useDataQuery('grid-snapshot', (s) => s.getGridSnapshot(), { refreshIntervalMs: 60_000 });
  const [focusId, setFocusId] = useState<NodeId | null>(null);
  const [view, setView] = useState<ViewMode>('graph');
  const [houseId, setHouseId] = useState<NodeId | null>(null);
  const appliedParam = useRef(false);
  const snapshot = snapshotQuery.data;

  // Apply a deep link (#/grid/<node>) once, when the snapshot is first available.
  useEffect(() => {
    if (snapshot === undefined || appliedParam.current) return;
    appliedParam.current = true;
    const target = focusParam === null ? undefined : snapshot.nodes[focusParam];
    if (target === undefined) return;
    const area = areaFor(snapshot, target.id);
    if (area !== undefined) setFocusId(area.id);
    if (target.level === 'house') setHouseId(target.id);
  }, [snapshot, focusParam]);

  const focus: AreaNode | undefined = useMemo(() => {
    if (snapshot === undefined) return undefined;
    return areaFor(snapshot, focusId) ?? areaFor(snapshot, snapshot.rootId);
  }, [snapshot, focusId]);

  const aggregate = useDataQuery(`aggregate:${focus?.id ?? ''}`, (s) => s.getAreaAggregate(focus?.id ?? ''), {
    enabled: focus !== undefined,
    refreshIntervalMs: 60_000,
  });

  const onSearch = (result: NodeSearchResult) => {
    if (snapshot === undefined) return;
    const area = areaFor(snapshot, result.nodeId);
    if (area !== undefined) setFocusId(area.id);
    setHouseId(result.level === 'house' ? result.nodeId : null);
  };

  const goUp = () => {
    if (focus?.parentId !== null && focus?.parentId !== undefined) setFocusId(focus.parentId);
  };

  return (
    <div>
      <PageHeader
        title={t('grid.title')}
        description={t('grid.description')}
        actions={<GridSearch onSelect={onSearch} />}
      />
      <QueryBoundary query={snapshotQuery} loadingLines={10}>
        {(snap) =>
          focus === undefined ? null : (
            <div className="space-y-4">
              <GridStatsBar aggregate={aggregate.data} name={focus.level === 'country' ? t('grid.countryName') : focus.name} />
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
                <Card
                  bodyClassName="p-2 sm:p-3"
                  title={<GridBreadcrumbs path={pathTo(snap, focus.id)} onSelect={setFocusId} />}
                  actions={
                    <Segmented
                      ariaLabel={t('grid.viewMode')}
                      value={view}
                      onChange={setView}
                      options={[
                        { value: 'graph', label: t('grid.viewGraph') },
                        { value: 'list', label: t('grid.viewList') },
                      ]}
                    />
                  }
                >
                  {view === 'graph' ? (
                    <GraphCanvas
                      snapshot={snap}
                      focus={focus}
                      mode={isMobile ? 'stacked' : 'radial'}
                      onDrill={setFocusId}
                      onOpenHouse={setHouseId}
                      onGoUp={goUp}
                      selectedHouseId={houseId}
                    />
                  ) : (
                    <GridListView focus={focus} snapshot={snap} onDrill={setFocusId} onOpenHouse={setHouseId} />
                  )}
                  <p className="flex items-center gap-1.5 px-2 pb-1 pt-2 text-xs text-ink-subtle">
                    {view === 'graph' ? <Network aria-hidden="true" className="size-3.5" /> : <List aria-hidden="true" className="size-3.5" />}
                    {isMobile ? t('grid.helpMobile') : t('grid.helpDesktop')}
                  </p>
                </Card>
                <Card>
                  <GridLegend counts={focus.stateCounts} />
                </Card>
              </div>
              <HouseDrawer
                snapshot={snap}
                houseId={houseId}
                onClose={() => setHouseId(null)}
                onOpenIncident={(incidentId) => navigate('incidents', incidentId)}
              />
            </div>
          )
        }
      </QueryBoundary>
    </div>
  );
}
