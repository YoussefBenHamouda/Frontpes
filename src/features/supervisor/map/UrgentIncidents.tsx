/**
 * Floating "Urgent incidents" HUD for the full-bleed grid map. It floats along
 * the right edge of the canvas (it never splits or shrinks it). Incidents come from
 * the data service. Ranking: outages / critical faults first, then overload and
 * high-load issues, newest first. Clicking a row flies the camera to the home,
 * pulses its circuit and opens the house drawer (handled by the parent).
 */
import { useMemo } from 'react';
import { ChevronDown, ChevronUp, Siren } from 'lucide-react';
import type { AnomalyType, GridSnapshot, Incident, IncidentPriority, IncidentStatus, NodeId } from '@/types';
import { useDataQuery } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { PRIORITY_SPEC } from '@/components/ui/tones';

const ACTIVE: ReadonlySet<IncidentStatus> = new Set(['awaiting_decision', 'approved', 'dispatched']);
const CRITICAL_TYPES: ReadonlySet<AnomalyType> = new Set(['outage', 'safety_hazard']);
const LOAD_TYPES: ReadonlySet<AnomalyType> = new Set(['overload', 'consumption_spike', 'voltage_sag', 'voltage_swell']);
const PRIORITY_RANK: Readonly<Record<IncidentPriority, number>> = { critical: 3, high: 2, medium: 1, low: 0 };

export interface UrgentIncident {
  readonly incident: Incident;
  /** 0 = outage / critical fault, 1 = overload / high load. */
  readonly tier: 0 | 1;
  /** Node the camera flies to: the first affected home, else the incident node. */
  readonly target: NodeId;
}

/** Active incidents that need a fast response, most urgent first. */
export function rankUrgent(incidents: readonly Incident[], snapshot: GridSnapshot): UrgentIncident[] {
  const ranked: UrgentIncident[] = [];
  for (const incident of incidents) {
    if (!ACTIVE.has(incident.status)) continue;
    const target = incident.affectedHouseIds[0] ?? incident.nodeId;
    const state = snapshot.nodes[target]?.state;
    const { anomalyType, priority } = incident.ai;
    const tier = CRITICAL_TYPES.has(anomalyType) || priority === 'critical' || state === 'confirmed_fault' || state === 'power_off' ? 0 : LOAD_TYPES.has(anomalyType) || priority === 'high' ? 1 : null;
    if (tier === null) continue;
    ranked.push({ incident, tier, target });
  }
  return ranked.sort(
    (a, b) =>
      a.tier - b.tier ||
      PRIORITY_RANK[b.incident.ai.priority] - PRIORITY_RANK[a.incident.ai.priority] ||
      b.incident.detectedAt.localeCompare(a.incident.detectedAt),
  );
}

interface UrgentIncidentsProps {
  readonly snapshot: GridSnapshot;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onLocate: (item: UrgentIncident) => void;
}

export function UrgentIncidents({ snapshot, open, onToggle, onLocate }: UrgentIncidentsProps) {
  const { t, place } = useT();
  const query = useDataQuery('incidents:all', (s) => s.listIncidents({}), { refreshIntervalMs: 60_000 });
  const urgent = useMemo(() => rankUrgent(query.data ?? [], snapshot), [query.data, snapshot]);
  const count = urgent.length;

  return (
    <section className={cn('map-hud map-incidents', open && 'is-open')} aria-label={t('map.incidents.title')}>
      <button
        type="button"
        className="map-incidents-toggle focus-ring"
        aria-expanded={open}
        aria-controls="map-incidents-list"
        aria-label={open ? t('map.incidents.hide', { count }) : t('map.incidents.show', { count })}
        onClick={onToggle}
      >
        <Siren aria-hidden="true" className="map-incidents-icon size-4" />
        <span className="flex-1 text-left">{t('map.incidents.title')}</span>
        <span data-tone={count > 0 ? 'confirmed_fault' : 'normal'} className="map-incidents-count numeric">
          {count}
        </span>
        {open ? <ChevronUp aria-hidden="true" className="size-4" /> : <ChevronDown aria-hidden="true" className="size-4" />}
      </button>
      {open && (
        <div id="map-incidents-list" className="map-incidents-body">
          {query.data === undefined ? (
            <p className="px-3 py-2 text-xs text-ink-muted">{t('map.incidents.loading')}</p>
          ) : count === 0 ? (
            <p className="px-3 py-2 text-xs text-ink-muted">{t('map.incidents.empty')}</p>
          ) : (
            <ul className="divide-y divide-line">
              {urgent.map((item) => {
                const { incident } = item;
                const spec = PRIORITY_SPEC[incident.ai.priority];
                const Icon = spec.icon;
                const target = snapshot.nodes[item.target];
                const where = [incident.location.neighborhoodName, incident.location.regionName].filter((part): part is string => part !== null).map(place).join(' · ');
                const house = target?.level === 'house' ? place(target.name) : place(incident.location.nodeName);
                const extra = incident.affectedHouseIds.length - 1;
                return (
                  <li key={incident.id}>
                    <button
                      type="button"
                      className="map-incident-row focus-ring"
                      aria-label={t('map.incidents.locate', { type: t(`map.anomaly.${incident.ai.anomalyType}`), place: `${house}, ${where}`, priority: t(`priority.${incident.ai.priority}`) })}
                      onClick={() => onLocate(item)}
                    >
                      <span data-tone={spec.tone} className={cn('map-incident-dot', item.tier === 0 && 'is-critical')} aria-hidden="true">
                        <Icon className="size-3" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.8125rem] font-semibold text-ink">{t(`map.anomaly.${incident.ai.anomalyType}`)}</span>
                        <span className="block truncate text-xs text-ink-muted">{where}</span>
                        <span className="block truncate text-xs text-ink-subtle">
                          {house}
                          {extra > 0 && ` ${t('map.incidents.more', { count: extra })}`}
                        </span>
                      </span>
                      <span className="map-incident-priority">{t(`priority.${incident.ai.priority}`)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
