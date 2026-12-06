/**
 * Operational status roll-up for the tiered grid map (one rule for the mock data and the 3D scene,
 * so a territory's surface colour always matches its data status).
 *
 * Leaves: a sector is critical when its MT/BT post is overloaded (>= 95 %) or at least 10 % of its
 * smart-metered buildings have a confirmed fault / outage; warning when its post is stressed
 * (>= 85 %), any building has a confirmed fault, or at least 10 % carry an AI anomaly /
 * investigation; nominal otherwise. Legacy and unconnected sectors report no telemetry and keep
 * those tones (never an invented "nominal").
 * Parents (delegation → governorate → region) roll up their children's statuses:
 *   - no connected child: legacy if any child is legacy, else unconnected;
 *   - critical when at least half of the connected children are critical;
 *   - warning when at least half of the connected children are warning or worse;
 *   - nominal otherwise.
 */
import type { NodeState, TierStatus } from '@/types';

export const TIER_STATUS_RANK: Readonly<Record<TierStatus, number>> = {
  unconnected: 0,
  legacy: 1,
  nominal: 2,
  warning: 3,
  critical: 4,
};

/** Share of connected children that escalates the parent. */
const ESCALATE_SHARE = 1 / 2;
export const OVERLOAD_PCT = 95;
/** Share of a sector's smart-metered buildings in alert that escalates the sector. */
export const ALERT_SHARE = 0.1;
export const STRESS_PCT = 85;

/** Live node state → status colour class (prosumer export is healthy). */
export function tierStatusOfNodeState(state: NodeState): TierStatus {
  if (state === 'confirmed_fault' || state === 'power_off') return 'critical';
  if (state === 'ai_anomaly' || state === 'under_investigation') return 'warning';
  return 'nominal';
}

export function worstTierStatus(a: TierStatus, b: TierStatus): TierStatus {
  return TIER_STATUS_RANK[a] >= TIER_STATUS_RANK[b] ? a : b;
}

export function rollUpTierStatus(children: readonly TierStatus[]): TierStatus {
  let critical = 0;
  let warning = 0;
  let connected = 0;
  let legacy = 0;
  for (const status of children) {
    if (status === 'critical') critical += 1;
    else if (status === 'warning') warning += 1;
    else if (status === 'legacy') legacy += 1;
    if (TIER_STATUS_RANK[status] >= TIER_STATUS_RANK.nominal) connected += 1;
  }
  if (connected === 0) return legacy > 0 ? 'legacy' : 'unconnected';
  if (critical / connected >= ESCALATE_SHARE) return 'critical';
  if ((critical + warning) / connected >= ESCALATE_SHARE) return 'warning';
  return 'nominal';
}
