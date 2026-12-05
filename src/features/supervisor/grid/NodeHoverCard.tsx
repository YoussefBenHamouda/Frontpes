import type { GridNode } from '@/types';
import { NODE_STATES } from '@/types';
import { useT } from '@/i18n/useT';
import { NodeStateBadge } from '@/components/ui/Badges';
import { NODE_STATE_SPEC } from '@/components/ui/tones';

interface NodeHoverCardProps {
  readonly node: GridNode;
  readonly leftPct: number;
  readonly topPct: number;
}

/** Desktop-only summary shown on hover/focus; not interactive. */
export function NodeHoverCard({ node, leftPct, topPct }: NodeHoverCardProps) {
  const { t, fmt } = useT();
  const clampedLeft = Math.min(85, Math.max(15, leftPct));
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-10 w-64 -translate-x-1/2 -translate-y-full animate-fade-in rounded-xl border border-line bg-surface p-3 text-sm shadow-raised"
      style={{ left: `${clampedLeft.toString()}%`, top: `calc(${topPct.toString()}% - 10px)` }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="truncate font-semibold text-ink">{node.level === 'country' ? t('grid.countryName') : node.name}</p>
        <NodeStateBadge state={node.state} />
      </div>
      {node.level === 'house' ? (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-ink-muted">
          <dt>{t('grid.activePower')}</dt>
          <dd className="text-right font-medium tabular-nums text-ink">
            {node.telemetry.activePowerKw === null ? t('common.noData') : t('unit.kwValue', { value: fmt.number(node.telemetry.activePowerKw, 2) })}
          </dd>
          <dt>{t('grid.voltage')}</dt>
          <dd className="text-right font-medium tabular-nums text-ink">
            {node.telemetry.voltageV === null ? t('common.noData') : t('unit.voltValue', { value: fmt.number(node.telemetry.voltageV, 0) })}
          </dd>
          {node.isProsumer && (
            <>
              <dt>{t('grid.exportNow')}</dt>
              <dd className="text-right font-medium tabular-nums text-ink">
                {node.telemetry.exportPowerKw === null ? t('common.noData') : t('unit.kwValue', { value: fmt.number(node.telemetry.exportPowerKw, 2) })}
              </dd>
            </>
          )}
        </dl>
      ) : (
        <>
          <p className="text-ink-muted">
            {t('grid.homesCount', { count: node.houseCount })} ·{' '}
            {node.totalLoadKw === null ? t('common.noData') : t('unit.kwValue', { value: fmt.number(node.totalLoadKw, 1) })}
          </p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {NODE_STATES.filter((state) => node.stateCounts[state] > 0).map((state) => {
              const Icon = NODE_STATE_SPEC[state].icon;
              return (
                <li key={state} data-tone={state} className="tone-badge">
                  <Icon aria-hidden="true" className="size-3.5" />
                  <span className="tabular-nums">{node.stateCounts[state]}</span>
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
