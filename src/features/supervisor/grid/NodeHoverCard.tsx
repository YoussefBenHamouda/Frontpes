import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { GridNode, GridSnapshot } from '@/types';
import { NODE_STATES } from '@/types';
import { useT } from '@/i18n/useT';
import { NodeStateBadge } from '@/components/ui/Badges';
import { NODE_STATE_SPEC } from '@/components/ui/tones';

interface NodeHoverCardProps {
  readonly node: GridNode;
  readonly snapshot: GridSnapshot;
  /** Pointer position (px) inside the map viewport. */
  readonly x: number;
  readonly y: number;
  /** Viewport size (px): the card is clamped inside it. */
  readonly width: number;
  readonly height: number;
}

const GAP = 16;
const MARGIN = 8;

/** Places a floating card next to the pointer, flipping and clamping so it never leaves the viewport. */
export function useClampedPosition(x: number, y: number, width: number, height: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = x + GAP;
    if (left + w > width - MARGIN) left = x - GAP - w;
    let top = y - h - GAP;
    if (top < MARGIN) top = y + GAP;
    left = Math.min(Math.max(MARGIN, left), Math.max(MARGIN, width - w - MARGIN));
    top = Math.min(Math.max(MARGIN, top), Math.max(MARGIN, height - h - MARGIN));
    setPosition((prev) => (prev !== null && Math.abs(prev.left - left) < 0.5 && Math.abs(prev.top - top) < 0.5 ? prev : { left, top }));
  }, [x, y, width, height]);
  return { ref, style: position === null ? { left: x, top: y, visibility: 'hidden' as const } : { left: position.left, top: position.top } };
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <>
      <dt className="truncate">{label}</dt>
      <dd className="text-right font-medium numeric text-ink">{children}</dd>
    </>
  );
}

/** Desktop-only rich summary shown on hover; not interactive (never blocks clicks). */
export function NodeHoverCard({ node, snapshot, x, y, width, height }: NodeHoverCardProps) {
  const { t, fmt, place } = useT();
  const { ref, style } = useClampedPosition(x, y, width, height);
  const kw = (value: number | null, digits = 1) => (value === null ? t('common.noData') : t('unit.kwValue', { value: fmt.number(value, digits) }));
  const parent = node.parentId === null ? undefined : snapshot.nodes[node.parentId];
  const parentFeeder = parent !== undefined && parent.level !== 'house' ? parent.feeder : undefined;
  const grandParent = parent?.parentId === null || parent === undefined ? undefined : snapshot.nodes[parent.parentId];

  return (
    <div ref={ref} role="tooltip" className="map-hover-card pointer-events-none absolute z-20 w-72 rounded-xl p-3 text-sm surface-glass" style={style}>
      <div className="mb-1 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{node.level === 'country' ? t('grid.countryName') : place(node.name)}</p>
          <p className="truncate text-xs text-ink-subtle">
            {t(`nodeLevel.${node.level}`)}
            {node.level === 'neighborhood' && parent !== undefined && ` · ${place(parent.name)}`}
            {node.level === 'house' && parent !== undefined && ` · ${place(parent.name)}${grandParent === undefined ? '' : `, ${place(grandParent.name)}`}`}
          </p>
        </div>
        <NodeStateBadge state={node.state} />
      </div>

      {node.level === 'house' ? (
        <>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-ink-muted">
            {node.loadClass !== undefined && <Row label={t('grid.loadClass')}>{t(`loadClass.${node.loadClass}`)}</Row>}
            <Row label={t('grid.activePower')}>{kw(node.telemetry.activePowerKw, 2)}</Row>
            <Row label={t('grid.voltage')}>{node.telemetry.voltageV === null ? t('common.noData') : t('unit.voltValue', { value: fmt.number(node.telemetry.voltageV, 0) })}</Row>
            {node.isProsumer && <Row label={t('grid.exportNow')}>{kw(node.telemetry.exportPowerKw, 2)}</Row>}
            {node.installedPvKwp !== null && <Row label={t('grid.pvInstalled')}>{`${fmt.number(node.installedPvKwp, 1)} ${t('unit.kwp')}`}</Row>}
            {parentFeeder !== undefined && <Row label={t('grid.feeder')}>{parentFeeder.feederId}</Row>}
            {node.block !== undefined && (
              <Row label={t('grid.streetBlock')}>{t('grid.blockSide', { block: node.block.blockId.split('_b').at(-1) ?? '', side: t(`grid.streetSide.${node.block.side.toString() as '0' | '1'}`) })}</Row>
            )}
            {node.activeIncidentId !== null && <Row label={t('grid.activeIncident')}>{node.activeIncidentId}</Row>}
          </dl>
          <p className="mt-2 text-xs text-ink-subtle">{t('grid.clickForDetails')}</p>
        </>
      ) : (
        <>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-ink-muted">
            <Row label={t('grid.stats.homes')}>{fmt.number(node.houseCount, 0)}</Row>
            <Row label={t('grid.stats.load')}>{kw(node.totalLoadKw)}</Row>
            {node.totalLoadKw !== null && node.capacityKw !== null && node.capacityKw > 0 && (
              <Row label={t('grid.capacityUse')}>{fmt.percent((node.totalLoadKw / node.capacityKw) * 100, 0)}</Row>
            )}
            <Row label={t('grid.stats.green')}>{kw(node.greenGenerationKw)}</Row>
            {node.energyProfile !== undefined && <Row label={t('grid.profile')}>{t(`profile.${node.energyProfile}`)}</Row>}
            {node.feeder !== undefined && node.level === 'region' && <Row label={t('grid.substation')}>{node.feeder.substationName}</Row>}
            {node.feeder !== undefined && node.level === 'neighborhood' && <Row label={t('grid.feeder')}>{node.feeder.feederId}</Row>}
          </dl>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {NODE_STATES.filter((state) => node.stateCounts[state] > 0).map((state) => {
              const Icon = NODE_STATE_SPEC[state].icon;
              return (
                <li key={state} data-tone={state} className="tone-badge" title={t(`nodeState.${state}`)}>
                  <Icon aria-hidden="true" className="size-3.5" />
                  <span className="numeric">{node.stateCounts[state]}</span>
                  <span className="sr-only">{t(`nodeState.${state}`)}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-ink-subtle">{t('grid.clickToDrill')}</p>
        </>
      )}
    </div>
  );
}
