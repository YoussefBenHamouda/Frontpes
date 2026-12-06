/**
 * Backend-strict summaries for the five-level grid map: the national overview strip (level 1) and
 * the zone hover card (region, governorate, delegation). Every figure comes from typed fields of
 * `NationalOverview` / `RegionDetail` / `GovernorateDetail` / `DelegationDetail` (`TierMetrics`,
 * status counts); nothing is derived from data the service does not model. Colours are the
 * `--map-tier-*` tokens, so the dots match the 3D surface colours.
 */
import { AlertTriangle, ChevronRight } from 'lucide-react';
import type { ConnectivityStatus, NationalOverview, TierMetrics, TierStatus, TierStatusCounts } from '@/types';
import { TIER_STATUSES } from '@/types';
import { useT } from '@/i18n/useT';
import { useClampedPosition } from '../grid/NodeHoverCard';

type Translator = ReturnType<typeof useT>;

/** Display order: worst first, so the eye lands on what needs attention. */
const STATUS_ORDER: readonly TierStatus[] = TIER_STATUSES;
const CONNECTIVITY_ORDER: readonly ConnectivityStatus[] = ['smart_ami', 'legacy_electrified', 'unconnected'];

export function StatusDot({ status }: { readonly status: TierStatus }) {
  return <span className="map-status-dot" data-status={status} aria-hidden="true" />;
}

export function countStatuses(statuses: readonly TierStatus[]): TierStatusCounts {
  const counts: Record<TierStatus, number> = { critical: 0, warning: 0, nominal: 0, legacy: 0, unconnected: 0 };
  for (const status of statuses) counts[status] += 1;
  return counts;
}

export function incidentCountLabel(t: Translator['t'], count: number): string {
  return count === 1 ? t('map.hc.incidents.one') : t('map.hc.incidents', { count });
}

/** MW at or above 1, kW below, so small zones never read as "0.0 MW". */
function power({ t, fmt }: Translator, mw: number): string {
  return mw >= 1 ? t('map.tier.mw', { value: fmt.number(mw, 1) }) : t('unit.kwValue', { value: fmt.number(mw * 1000, 0) });
}

function StatusChips({ counts }: { readonly counts: TierStatusCounts }) {
  const { t } = useT();
  return (
    <ul className="map-hc-chips">
      {STATUS_ORDER.filter((status) => counts[status] > 0).map((status) => (
        <li key={status} className="numeric">
          <StatusDot status={status} />
          {counts[status]} {t(`map.status.${status}`)}
        </li>
      ))}
    </ul>
  );
}

function ConnectivityLine({ metrics }: { readonly metrics: TierMetrics }) {
  const { t, fmt } = useT();
  return (
    <ul className="map-hc-chips">
      {CONNECTIVITY_ORDER.map((conn) => (
        <li key={conn} className="numeric">
          <span className="map-conn-dot" data-conn={conn} aria-hidden="true" />
          {fmt.number(metrics.buildingsByConnectivity[conn], 0)} {t(`conn.${conn}.short`)}
        </li>
      ))}
    </ul>
  );
}

/** National strip, shown in the level-1 HUD. */
export function NationalStrip({ overview, regionStatuses }: { readonly overview: NationalOverview | undefined; readonly regionStatuses: readonly TierStatus[] }) {
  const translator = useT();
  const { t, fmt } = translator;
  if (overview === undefined) return null;
  /* Same effective statuses as the 3D surfaces (tier roll-up worsened by live alerts). */
  const regions = countStatuses(regionStatuses);
  const total = regionStatuses.length;
  const m = overview.metrics;
  const buildings = Math.max(1, CONNECTIVITY_ORDER.reduce((sum, conn) => sum + m.buildingsByConnectivity[conn], 0));
  const share = (conn: ConnectivityStatus) => Math.round((m.buildingsByConnectivity[conn] / buildings) * 100);
  return (
    <section className="map-ov numeric" aria-label={t('map.ov.title')}>
      <div>
        <p className="map-ov-head">{t('map.ov.regions')}</p>
        <p className="map-ov-main">{t('map.ov.nominalOf', { nominal: regions.nominal, total })}</p>
        <StatusChips counts={regions} />
      </div>
      <div>
        <p className="map-ov-head">{t('map.ov.demandPv')}</p>
        <p className="map-ov-main">{power(translator, m.loadMw)}</p>
        <p className="map-ov-sub">
          {t('map.ov.pvLine', { pv: power(translator, m.pvMw), sites: fmt.number(m.pvSites, 0) })}
        </p>
      </div>
      <div>
        <p className="map-ov-head">{t('map.ov.coverage')}</p>
        <p className="map-ov-main">
          {m.activeIncidents > 0 ? (
            <span className="map-ov-incidents">
              <AlertTriangle aria-hidden="true" className="size-3.5" />
              {incidentCountLabel(t, m.activeIncidents)}
            </span>
          ) : (
            t('map.hc.noIncidents')
          )}
        </p>
        <ul className="map-hc-chips">
          {CONNECTIVITY_ORDER.map((conn) => (
            <li key={conn}>
              <span className="map-conn-dot" data-conn={conn} aria-hidden="true" />
              {share(conn)} % {t(`conn.${conn}.short`)}
            </li>
          ))}
        </ul>
      </div>
      <p className="map-ov-foot">{t('map.tier.simulated')}</p>
    </section>
  );
}

export interface ZoneCardProps {
  readonly title: string;
  readonly status: TierStatus;
  /** "4 governorates", "6 delegations", "5 sectors". */
  readonly childLabel: string;
  readonly childStatus: TierStatusCounts;
  readonly metrics: TierMetrics;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly drillable: boolean;
}

/** Hover card for region, governorate and delegation territories. */
export function ZoneCard({ title, status, childLabel, childStatus, metrics, x, y, width, height, drillable }: ZoneCardProps) {
  const translator = useT();
  const { t, fmt } = translator;
  const { ref, style } = useClampedPosition(x, y, width, height);
  return (
    <div ref={ref} role="tooltip" className="map-hover-card map-hc pointer-events-none absolute z-20 rounded-lg surface-glass" style={style}>
      <p className="map-hc-title">
        <span>{title}</span>
        <span className="map-hc-badge" data-status={status}>
          <StatusDot status={status} />
          {t(`map.status.${status}`)}
        </span>
      </p>
      <p className="map-hc-sub numeric">{childLabel}</p>
      <StatusChips counts={childStatus} />
      <dl className="map-hc-grid numeric">
        <div>
          <dt>{t('map.stats.load')}</dt>
          <dd>{power(translator, metrics.loadMw)}</dd>
        </div>
        <div>
          <dt>{t('map.tier.pv')}</dt>
          <dd>
            {power(translator, metrics.pvMw)} · {t('map.hc.sites', { count: fmt.number(metrics.pvSites, 0) })}
          </dd>
        </div>
        {metrics.ratedMva > 0 && (
          <div className="col-span-2">
            <dt>{t('map.hc.capacity')}</dt>
            <dd>
              {t('map.hc.mva', { value: fmt.number(metrics.ratedMva, 1) })} · {t('map.hc.utilized', { pct: metrics.utilizationPct })}
            </dd>
          </div>
        )}
      </dl>
      <ConnectivityLine metrics={metrics} />
      {metrics.activeIncidents > 0 && (
        <p className="map-ov-incidents numeric">
          <AlertTriangle aria-hidden="true" className="size-3.5" />
          {incidentCountLabel(t, metrics.activeIncidents)}
        </p>
      )}
      <p className="map-hc-foot">
        <span>{t('map.tier.simulated')}{metrics.buildingsByConnectivity.legacy_electrified > 0 ? ` · ${t('map.hc.legacyEstimated')}` : ''}</span>
        {drillable && (
          <span className="map-hc-drill">
            {t('map.hc.drill')}
            <ChevronRight aria-hidden="true" className="size-3 rtl:-scale-x-100" />
          </span>
        )}
      </p>
    </div>
  );
}
