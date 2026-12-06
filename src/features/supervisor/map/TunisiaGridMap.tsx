/**
 * Supervisor grid map: a full-bleed, sculptural 3D model of Tunisia only
 * (Three.js, lazy chunk) driven by one five-level ladder:
 * National → Dispatch region → Governorate → Delegation → Street (sector diorama).
 * Clicks, breadcrumbs, Back and Esc move on the ladder; every move is a camera
 * flight with a synchronised crossfade, and the labels of the old level are
 * swapped for the new ones at mid-flight (the scene says when). Urgent
 * incidents and house search resolve a monitored home to its sector and fly
 * straight into the street diorama with the stand-in building highlighted.
 * Only translucent glass HUD floats over the canvas. Colours come from CSS
 * tokens (mapTheme.ts), data from the data service.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Box, ChevronDown, ChevronUp, Home, Layers, Minus, Plus, Square, Sun, X, Zap } from 'lucide-react';
import type { AreaNode, ConnectivityStatus, DelegationDetail, GovernorateDetail, GridSnapshot, MeterPointLocation, NodeId, NodeState, RegionDetail, SectorStreetView, TierStatus } from '@/types';
import { DISPATCH_REGION_IDS, NODE_STATES, TIER_STATUSES } from '@/types';
import { getDataService } from '@/services/dataService';
import { useDataQuery } from '@/hooks/useDataQuery';
import { MOBILE_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { rollUpTierStatus, tierStatusOfNodeState, worstTierStatus } from '@/lib/tierStatus';
import { InlineAlert } from '@/components/ui/Feedback';
import { Switch } from '@/components/ui/Form';
import { NODE_STATE_SPEC } from '@/components/ui/tones';
import { GridBreadcrumbs } from '../grid/GridPanels';
import { NodeHoverCard, useClampedPosition } from '../grid/NodeHoverCard';
import type { GridScene } from './gridScene';
import { TIER_ROOT, tierParent, type TierLevel, type TierState, type TierTarget } from './mapMeta';
import { prefersReducedMotion, readMapPalette } from './mapTheme';
import { countStatuses, incidentCountLabel, NationalStrip, StatusDot, ZoneCard } from './TierOverview';
import { UrgentIncidents, type UrgentIncident } from './UrgentIncidents';

interface TunisiaGridMapProps {
  readonly snapshot: GridSnapshot;
  readonly focus: AreaNode;
  readonly selectedHouseId: NodeId | null;
  readonly onFocus: (nodeId: NodeId) => void;
  readonly onOpenHouse: (nodeId: NodeId) => void;
  readonly viewSwitch: ReactNode;
  readonly search: ReactNode;
  readonly hoverEnabled: boolean;
  readonly help: string;
}

const ALERTING: ReadonlySet<NodeState> = new Set(['ai_anomaly', 'confirmed_fault', 'power_off', 'under_investigation']);
const TIER_STEPS = ['map.tier.national', 'map.tier.zone', 'map.tier.governorate', 'map.tier.delegation', 'map.tier.street'] as const;

/** A located home: the street-view building that stands in for its meter point. */
interface Located {
  readonly location: MeterPointLocation;
  readonly state: NodeState;
}

interface TierCardProps {
  readonly hover: { readonly target: TierTarget; readonly x: number; readonly y: number };
  readonly delData: DelegationDetail | undefined;
  readonly secData: SectorStreetView | undefined;
  readonly located: Located | null;
  readonly snapshot: GridSnapshot;
  readonly width: number;
  readonly height: number;
}

/** Hover summary for ladder targets (dispatch zone, delegation, sector, building). */
function TierCard({ hover, delData, secData, located, snapshot, width, height }: TierCardProps) {
  const { t, fmt, place } = useT();
  const { ref, style } = useClampedPosition(hover.x, hover.y, width, height);
  const { target } = hover;
  let title = '';
  let status: ConnectivityStatus | null = null;
  let tier: TierStatus | null = null;
  const lines: string[] = [];
  if (target.kind === 'sector') {
    const sec = delData?.sectors.find((x) => x.id === target.id);
    title = sec?.name ?? '';
    status = sec?.connectivity ?? null;
    tier = sec?.status ?? null;
    if (sec !== undefined) {
      lines.push(`${t('map.tier.buildings')}: ${sec.buildingCount} · ${t('map.stats.load')}: ${sec.loadKw === null ? t('common.noData') : t('unit.kwValue', { value: fmt.number(sec.loadKw, 0) })}${sec.connectivity === 'legacy_electrified' ? ` (${t('map.tier.estimated')})` : ''}`);
      if (sec.connectivity !== 'unconnected') lines.push(`${t('map.hc.capacity')}: ${t('unit.kvaValue', { value: sec.transformer.ratingKva })} · ${t('map.hc.utilized', { pct: sec.transformer.loadPct })}`);
      lines.push(`${t('map.tier.pv')}: ${t('unit.kwValue', { value: fmt.number(sec.pvExportKw, 1) })}`);
      if (sec.activeFaults > 0) lines.push(incidentCountLabel(t, sec.activeFaults));
      lines.push(`${t('map.tier.simulated')} · ${t('map.hc.drill')}`);
    }
  } else if (target.kind === 'building') {
    const b = secData?.buildings.find((x) => x.id === target.id);
    title = b?.name ?? '';
    status = b?.connectivity ?? null;
    if (b !== undefined) {
      lines.push(`${t(`building.${b.kind}`)} · ${t('map.tier.floors', { count: b.floors })}`);
      lines.push(b.loadKw === null ? t('map.tier.noMeter') : `${t('unit.kwValue', { value: fmt.number(b.loadKw, 1) })}${b.pvKwp === null ? '' : ` · PV ${fmt.number(b.pvKwp, 1)} kWp`}`);
      if (located?.location.buildingId === b.id) lines.push(t('map.tier.standIn', { name: place(snapshot.nodes[located.location.houseId]?.name ?? '') }));
    }
  }
  return (
    <div ref={ref} role="tooltip" className="map-hover-card pointer-events-none absolute z-20 max-w-64 rounded-lg px-3 py-2 text-sm surface-glass" style={style}>
      <p className="flex items-center gap-1.5 font-semibold text-ink">
        {status !== null && <ConnDot status={status} />}
        {title}
      </p>
      {status !== null && (
        <p className="flex items-center gap-1.5 text-xs text-ink-muted">
          {tier !== null && <StatusDot status={tier} />}
          {tier !== null && `${t(`map.status.${tier}`)} · `}
          {t(`conn.${status}`)}
        </p>
      )}
      {lines.map((line) => (
        <p key={line} className="text-xs text-ink-muted numeric">
          {line}
        </p>
      ))}
    </div>
  );
}

function ConnDot({ status }: { readonly status: ConnectivityStatus }) {
  return <span className="map-conn-dot" data-conn={status} aria-hidden="true" />;
}

function truncateTier(state: TierState, level: TierLevel): TierState {
  if (level <= 1) return TIER_ROOT;
  if (level === 2) return { ...state, level: 2, governorateId: null, delegationId: null, sectorId: null };
  if (level === 3) return { ...state, level: 3, delegationId: null, sectorId: null };
  return { ...state, level: 4, sectorId: null };
}

function sameTier(a: TierState, b: TierState): boolean {
  return a.level === b.level && a.dispatchId === b.dispatchId && a.governorateId === b.governorateId && a.delegationId === b.delegationId && a.sectorId === b.sectorId;
}

/** Keeps the last loaded value so the outgoing level's labels can fade out after its query is switched off. */
function useLast<T>(value: T | undefined): T | undefined {
  const ref = useRef(value);
  if (value !== undefined) ref.current = value;
  return ref.current;
}

export function TunisiaGridMap({ snapshot, focus, selectedHouseId, onFocus, onOpenHouse, viewSwitch, search, hoverEnabled, help }: TunisiaGridMapProps) {
  const { t, fmt, place } = useT();
  const viewportRef = useRef<HTMLDivElement>(null);
  const labelLayerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GridScene | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [flat, setFlat] = useState(false);
  const [flatRelief, setFlatRelief] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  // Phones: breadcrumb + level + stats collapse into one summary chip so the map fills the screen on load.
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [hudOpen, setHudOpen] = useState(false);
  // Open by default on desktop; a compact pill on phones so the map stays visible.
  const [incidentsOpen, setIncidentsOpen] = useState(() => !window.matchMedia(MOBILE_QUERY).matches);
  const [filter, setFilter] = useState<ReadonlySet<NodeState> | null>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });

  /* Ladder state, and the level whose labels are on screen (swapped at mid-flight). */
  const [tier, setTierState] = useState<TierState>(TIER_ROOT);
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const [labelTier, setLabelTier] = useState<TierState>(TIER_ROOT);
  const [tierHover, setTierHover] = useState<{ readonly target: TierTarget; readonly x: number; readonly y: number } | null>(null);
  const [selectedBuilding, setSelectedBuilding] = useState<NodeId | null>(null);
  const [located, setLocated] = useState<Located | null>(null);
  const locateRequest = useRef(0);

  const overviewQuery = useDataQuery('tier-overview', (s) => s.getNationalOverview());
  const overview = overviewQuery.data;
  const zoneQuery = useDataQuery(`tier-zone:${tier.dispatchId ?? ''}`, (s) => s.getRegionDetail(tier.dispatchId ?? 'grand_tunis'), { enabled: tier.level >= 2 && tier.dispatchId !== null });
  const govQuery = useDataQuery(`tier-gov:${tier.governorateId ?? ''}`, (s) => s.getGovernorateDetail(tier.governorateId ?? ''), { enabled: tier.level >= 3 && tier.governorateId !== null });
  const delQuery = useDataQuery(`tier-del:${tier.delegationId ?? ''}`, (s) => s.getDelegationDetail(tier.delegationId ?? ''), { enabled: tier.level >= 4 && tier.delegationId !== null });
  const secQuery = useDataQuery(`tier-sec:${tier.sectorId ?? ''}`, (s) => s.getSectorStreetView(tier.sectorId ?? ''), { enabled: tier.level >= 5 && tier.sectorId !== null });
  const zoneData = tier.level >= 2 && zoneQuery.data?.id === tier.dispatchId ? zoneQuery.data : undefined;
  const govData = tier.level >= 3 && govQuery.data?.governorate.governorateId === tier.governorateId ? govQuery.data : undefined;
  const delData = tier.level >= 4 && govData !== undefined && delQuery.data?.delegation.id === tier.delegationId ? delQuery.data : undefined;
  const secData = tier.level >= 5 && delData !== undefined && secQuery.data?.sector.id === tier.sectorId ? secQuery.data : undefined;
  // Label data follows the label level (it may lag the ladder while the old labels fade out).
  const lastZone = useLast<RegionDetail>(zoneData);
  const lastGov = useLast<GovernorateDetail>(govData);
  const lastDel = useLast<DelegationDetail>(delData);
  const lastSec = useLast<SectorStreetView>(secData);
  const zoneOf = (regionId: NodeId) => overview?.dispatchRegions.find((zone) => zone.governorateIds.includes(regionId))?.id ?? null;

  const latest = useRef({ snapshot, focus, onFocus, onOpenHouse, selectedHouseId });
  latest.current = { snapshot, focus, onFocus, onOpenHouse, selectedHouseId };

  /** Moves on the ladder and keeps the route focus (list view, search) in step. */
  const go = (next: TierState, keepLocated = false) => {
    if (sameTier(next, tierRef.current)) return;
    tierRef.current = next;
    setTierState(next);
    setSelectedBuilding(null);
    setTierHover(null);
    if (!keepLocated && next.level < 5) setLocated(null);
    const { snapshot: snap, focus: current, onFocus: focusNode } = latest.current;
    const wanted = next.level >= 4 && next.delegationId !== null && snap.nodes[next.delegationId] !== undefined ? next.delegationId : next.level >= 3 ? next.governorateId : snap.rootId;
    if (wanted !== null && wanted !== current.id) focusNode(wanted);
  };

  const choose = (target: TierTarget) => {
    const now = tierRef.current;
    if (target.kind === 'dispatch') {
      const zone = DISPATCH_REGION_IDS.find((id) => id === target.id);
      if (zone !== undefined) go({ level: 2, dispatchId: zone, governorateId: null, delegationId: null, sectorId: null });
    } else if (target.kind === 'governorate') go({ level: 3, dispatchId: zoneOf(target.id) ?? now.dispatchId, governorateId: target.id, delegationId: null, sectorId: null });
    else if (target.kind === 'delegation') go({ ...now, level: 4, delegationId: target.id, sectorId: null });
    else if (target.kind === 'sector') go({ ...now, level: 5, sectorId: target.id });
    else setSelectedBuilding((current) => (current === target.id ? null : target.id));
  };

  const stepOut = () => {
    if (tierRef.current.level > 1) go(tierParent(tierRef.current));
  };

  /** Deep link: resolve a monitored home to region → governorate → delegation → sector and fly into its street. */
  const locate = (nodeId: NodeId) => {
    const { snapshot: snap } = latest.current;
    const node = snap.nodes[nodeId];
    if (node === undefined) return;
    if (node.level !== 'house') {
      // An area incident: the closest ladder level that shows it.
      if (node.level === 'region') go({ level: 3, dispatchId: zoneOf(node.id), governorateId: node.id, delegationId: null, sectorId: null });
      else if (node.level === 'neighborhood' && node.parentId !== null) go({ level: 4, dispatchId: zoneOf(node.parentId), governorateId: node.parentId, delegationId: node.id, sectorId: null });
      return;
    }
    if (located?.location.houseId === nodeId && tierRef.current.sectorId === located.location.sectorId && tierRef.current.level === 5) return;
    const request = locateRequest.current + 1;
    locateRequest.current = request;
    getDataService()
      .locateMeterPoint(nodeId)
      .then((location) => {
        if (locateRequest.current !== request) return;
        setLocated({ location, state: latest.current.snapshot.nodes[nodeId]?.state ?? 'normal' });
        go({ level: 5, dispatchId: location.dispatchRegionId, governorateId: location.governorateId, delegationId: location.delegationId, sectorId: location.sectorId }, true);
      })
      .catch(() => {
        // No street view for this home: fall back to its delegation.
        if (node.parentId !== null) locate(node.parentId);
      });
  };

  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  const stepOutRef = useRef(stepOut);
  stepOutRef.current = stepOut;
  const locateRef = useRef(locate);
  locateRef.current = locate;

  // Create the Three.js scene once (its module is a lazy chunk).
  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    let cancelled = false;
    let scene: GridScene | null = null;
    const observer = new MutationObserver(() => scene?.applyPalette(readMapPalette()));
    const resize = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    resize.observe(viewport);
    import('./gridScene')
      .then(({ GridScene: Engine }) => {
        if (cancelled) return;
        try {
          scene = new Engine(
            viewport,
            readMapPalette(),
            {
              onBackdrop: () => stepOutRef.current(),
              onTierPick: (target) => chooseRef.current(target),
              // Called only when the hovered target changes (never per frame or per mouse move).
              onTierHover: (target, x, y) => setTierHover(target === null ? null : { target, x, y }),
              onLabelSwap: () => setLabelTier(tierRef.current),
            },
            prefersReducedMotion(),
          );
        } catch {
          setFailed(true);
          return;
        }
        sceneRef.current = scene;
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      observer.disconnect();
      resize.disconnect();
      scene?.dispose();
      sceneRef.current = null;
      setReady(false);
    };
  }, []);

  // Global Esc: one level up, wherever focus is (canvas, header, HUD), except while typing or with a drawer open.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target !== null && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (latest.current.selectedHouseId !== null || document.querySelector('[role="dialog"]') !== null) return;
      if (tierRef.current.level <= 1) return;
      event.preventDefault();
      stepOutRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (ready) sceneRef.current?.setFlatRelief(flatRelief);
  }, [flatRelief, ready]);

  useEffect(() => {
    if (overview !== undefined && ready) sceneRef.current?.setOverview(overview);
  }, [overview, ready]);

  // Data → scene, then labels.
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null || !ready) return;
    scene.setData(snapshot);
    scene.setLabelLayer(labelLayerRef.current);
  }, [snapshot, ready]);

  // Ladder → scene (plans the flight; async levels wait for their data inside the scene).
  useEffect(() => {
    if (ready) sceneRef.current?.setTier(tier);
  }, [tier, ready]);

  // Lazy tier data → scene: governorate tiles, delegation sectors, street diorama.
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null || !ready) return;
    scene.setGovernorateDetail(govData ?? null);
    scene.setDelegationDetail(delData ?? null);
    scene.setSectorView(secData ?? null);
  }, [govData, delData, secData, ready]);

  useEffect(() => sceneRef.current?.setSelectedBuilding(selectedBuilding), [selectedBuilding, secData, ready]);
  useEffect(() => {
    const live = located === null ? undefined : snapshot.nodes[located.location.houseId]?.state;
    sceneRef.current?.setIncidentBuilding(located?.location.buildingId ?? null, live ?? located?.state ?? 'normal');
  }, [located, secData, snapshot, ready]);

  // Route focus changed elsewhere (search, list): bring the ladder with it.
  useEffect(() => {
    if (overview === undefined || latest.current.selectedHouseId !== null) return;
    const now = tierRef.current;
    if (focus.level === 'country') {
      if (now.level >= 3) go(TIER_ROOT);
    } else if (focus.level === 'region') {
      if (now.governorateId !== focus.id || now.level < 3) go({ level: 3, dispatchId: zoneOf(focus.id), governorateId: focus.id, delegationId: null, sectorId: null });
    } else if (focus.level === 'neighborhood' && focus.parentId !== null) {
      if (now.delegationId !== focus.id || now.level < 4) go({ level: 4, dispatchId: zoneOf(focus.parentId), governorateId: focus.parentId, delegationId: focus.id, sectorId: null });
    }
  }, [focus.id, overview]);

  // A home opened elsewhere (search, the stand-in building): fly into its street view.
  useEffect(() => {
    if (selectedHouseId !== null && ready && overview !== undefined) locateRef.current(selectedHouseId);
  }, [selectedHouseId, ready, overview]);

  useEffect(() => sceneRef.current?.setStateFilter(filter), [filter, ready]);
  useEffect(() => {
    sceneRef.current?.setHoverEnabled(hoverEnabled);
    if (!hoverEnabled) setTierHover(null);
  }, [hoverEnabled, ready]);
  // Re-read and measure labels after any render that may have changed them (data, language, swap).
  useLayoutEffect(() => sceneRef.current?.refreshLabels());

  const locateIncident = (item: UrgentIncident) => locate(item.target);

  const toggleIncidents = () => {
    if (legendOpen) {
      setLegendOpen(false);
      setIncidentsOpen(true);
    } else setIncidentsOpen((open) => !open);
  };

  const toggleState = (state: NodeState) => {
    setFilter((current) => {
      const next = new Set(current ?? []);
      if (next.has(state)) next.delete(state);
      else next.add(state);
      return next.size === 0 ? null : next;
    });
  };

  const delegationOf = (id: NodeId | null) => govData?.delegations.find((d) => d.id === id);
  const sectorOf = (id: NodeId | null) => delData?.sectors.find((sector) => sector.id === id);
  const tierPath: { nodeId: string; name: string; level: 'country' | 'region' }[] = [{ nodeId: 'tier:1', name: t('grid.countryName'), level: 'country' }];
  if (tier.dispatchId !== null && tier.level >= 2) tierPath.push({ nodeId: 'tier:2', name: t(`dispatch.${tier.dispatchId}`), level: 'region' as const });
  if (tier.governorateId !== null && tier.level >= 3) tierPath.push({ nodeId: 'tier:3', name: place(snapshot.nodes[tier.governorateId]?.name ?? ''), level: 'region' as const });
  if (tier.delegationId !== null && tier.level >= 4) tierPath.push({ nodeId: 'tier:4', name: place(delegationOf(tier.delegationId)?.name ?? snapshot.nodes[tier.delegationId]?.name ?? ''), level: 'region' as const });
  if (tier.sectorId !== null && tier.level >= 5) tierPath.push({ nodeId: 'tier:5', name: sectorOf(tier.sectorId)?.name ?? '', level: 'region' as const });
  const hoveredBuilding = tierHover?.target.kind === 'building' ? tierHover.target.id : null;

  const zoneAlert = (governorateIds: readonly NodeId[]) =>
    governorateIds.some((id) => {
      const node = snapshot.nodes[id];
      return node !== undefined && node.level !== 'house' && (ALERTING.has(node.state) || NODE_STATES.some((s) => ALERTING.has(s) && node.stateCounts[s] > 0));
    });

  const tierStats = (): { label: string; value: string }[] => {
    const counts = (c: { delegations: number; sectors: number; buildings: number }) => [
      { label: t('map.tier.delegation'), value: String(c.delegations) },
      { label: t('map.tier.sectors'), value: String(c.sectors) },
      { label: t('map.tier.buildings'), value: fmt.number(c.buildings, 0) },
    ];
    if (tier.level === 1) {
      const mw = (overview?.dispatchRegions ?? []).reduce((sum, z) => sum + z.loadMw, 0);
      return [{ label: t('map.tier.zone'), value: String(overview?.dispatchRegions.length ?? 0) }, ...counts(overview?.counts ?? { delegations: 0, sectors: 0, buildings: 0 }), { label: t('map.stats.load'), value: t('map.tier.mw', { value: fmt.number(mw, 1) }) }];
    }
    if (tier.level === 2) {
      const zone = overview?.dispatchRegions.find((z) => z.id === tier.dispatchId);
      const c = zone?.counts ?? { delegations: 0, sectors: 0, buildings: 0 };
      return [
        { label: t('map.tier.governorate'), value: String(zone?.governorateIds.length ?? 0) },
        { label: t('map.tier.zones'), value: zoneData === undefined ? '…' : String(zoneData.posteSources.length) },
        { label: t('map.tier.delegation'), value: String(c.delegations) },
        { label: t('map.stats.load'), value: zone === undefined ? '…' : t('map.tier.mw', { value: fmt.number(zone.loadMw, 1) }) },
      ];
    }
    if (tier.level === 3 || tier.level === 4) {
      const d = tier.level === 4 ? delegationOf(tier.delegationId) : undefined;
      const c = tier.level === 3 ? govData?.governorate.counts : d === undefined ? undefined : { delegations: 1, sectors: d.sectorCount, buildings: d.buildingCount };
      return [...counts(c ?? { delegations: 0, sectors: 0, buildings: 0 }), { label: t('map.stats.load'), value: d?.loadKw == null ? t('common.noData') : t('unit.kwValue', { value: fmt.number(d.loadKw, 0) }) }].slice(tier.level === 3 ? 0 : 1, tier.level === 3 ? 3 : 4);
    }
    const sector = secData?.sector;
    if (sector === undefined) return [];
    return [
      { label: t('map.stats.load'), value: sector.loadKw === null ? t('common.noData') : `${t('unit.kwValue', { value: fmt.number(sector.loadKw, 0) })}${sector.connectivity === 'legacy_electrified' ? ` · ${t('map.tier.estimated')}` : ''}` },
      { label: t('map.tier.buildings'), value: String(sector.buildingCount) },
      { label: t('map.stats.transformer'), value: sector.connectivity === 'unconnected' ? '–' : `${sector.transformer.loadPct} % · ${t('unit.kvaValue', { value: sector.transformer.ratingKva })}` },
      { label: t('map.tier.pv'), value: t('unit.kwValue', { value: fmt.number(sector.pvExportKw, 1) }) },
      { label: t('map.tier.faults'), value: String(sector.activeFaults) },
    ];
  };

  /** Exactly the labels the label level allows; the scene positions and fades them. */
  const tierLabels = () => {
    const lt = labelTier;
    if (lt.level === 1) {
      return (overview?.dispatchRegions ?? []).map((zone) => {
        const alert = zoneAlert(zone.governorateIds);
        const mw = t('map.tier.mw', { value: fmt.number(zone.loadMw, 1) });
        return (
          <button key={zone.id} type="button" data-tier="dispatch" data-id={zone.id} data-kind="dispatch" className="map-label map-tier-label focus-ring" onClick={() => choose({ kind: 'dispatch', id: zone.id })} aria-label={`${t('map.tier.zoneAria', { name: t(`dispatch.${zone.id}`), count: zone.governorateIds.length })} ${mw}.${alert ? ` ${t('map.tier.alertActive')}.` : ''}`}>
            {alert && <span data-tone="confirmed_fault" className="map-label-dot map-label-alert" aria-hidden="true" />}
            <span>{t(`dispatch.${zone.id}`)}</span>
            <span className="map-label-load numeric">{mw}</span>
          </button>
        );
      });
    }
    if (lt.level === 2) {
      const zone = lastZone?.id === lt.dispatchId ? lastZone : undefined;
      const members = overview?.dispatchRegions.find((z) => z.id === lt.dispatchId)?.governorateIds ?? [];
      return members.map((id) => {
        const node = snapshot.nodes[id];
        if (node === undefined) return null;
        const Icon = NODE_STATE_SPEC[node.state].icon;
        const summary = zone?.governorates.find((g) => g.governorateId === id);
        const mw = summary === undefined ? null : t('map.tier.mw', { value: fmt.number(summary.loadMw, 1) });
        return (
          <button key={id} type="button" data-tier="governorate" data-id={id} data-kind="governorate" data-tone={node.state} className="map-label map-tier-label map-label-gov focus-ring" onClick={() => choose({ kind: 'governorate', id })} aria-label={t('map.tier.govAria', { name: place(node.name), state: t(`nodeState.${node.state}`), load: mw ?? t('common.noData') })}>
            <span className="map-label-icon" aria-hidden="true">
              <Icon className="size-3" />
            </span>
            <span>{place(node.name)}</span>
            {mw !== null && <span className="map-label-load numeric">{mw}</span>}
          </button>
        );
      });
    }
    if (lt.level === 3) {
      const gov = lastGov?.governorate.governorateId === lt.governorateId ? lastGov : undefined;
      return (gov?.delegations ?? []).map((d) => (
        <button key={d.id} type="button" data-tier="delegation" data-id={d.id} data-kind="delegation" className="map-label map-tier-label focus-ring" onClick={() => choose({ kind: 'delegation', id: d.id })} aria-label={`${t('map.tier.open', { name: place(d.name) })} · ${t(`conn.${d.connectivity}`)}`}>
          <ConnDot status={d.connectivity} />
          {place(d.name)}
          <span className="map-label-load">{t(`conn.${d.connectivity}.short`)}</span>
        </button>
      ));
    }
    if (lt.level === 4) {
      const del = lastDel?.delegation.id === lt.delegationId ? lastDel : undefined;
      return (del?.sectors ?? []).map((sector) => (
        <button key={sector.id} type="button" data-tier="sector" data-id={sector.id} data-kind="sector" className="map-label map-tier-label focus-ring" onClick={() => choose({ kind: 'sector', id: sector.id })} aria-label={`${t('map.tier.open', { name: sector.name })} · ${t(`conn.${sector.connectivity}`)}`}>
          <ConnDot status={sector.connectivity} />
          {t('map.tier.sectorLabel', { name: sector.name, pct: sector.connectivity === 'unconnected' ? '–' : sector.transformer.loadPct })}
        </button>
      ));
    }
    const view = lastSec?.sector.id === lt.sectorId ? lastSec : undefined;
    if (view === undefined) return null;
    const incidentId = located?.location.sectorId === view.sector.id ? located.location.buildingId : null;
    const poste = view.sector.connectivity === 'unconnected' ? null : (
      <span key={`${view.sector.id}:poste`} data-tier="poste" data-id={view.sector.id} data-kind="poste" className="map-label map-label-station map-tier-label">
        <Zap aria-hidden="true" className="size-3" />
        {t('map.tier.posteLabel', { name: view.sector.transformer.name, kva: view.sector.transformer.ratingKva, pct: view.sector.transformer.loadPct })}
      </span>
    );
    const buildings = view.buildings
      .filter((b) => b.id === selectedBuilding || b.id === hoveredBuilding || b.id === incidentId)
      .map((b) => {
        const home = b.id === incidentId && located !== null ? snapshot.nodes[located.location.houseId] : undefined;
        const state = home?.state ?? b.state;
        const Icon = NODE_STATE_SPEC[state].icon;
        const label = home === undefined ? b.name : t('map.tier.incidentHome', { name: place(home.name) });
        return (
          <button
            key={b.id}
            type="button"
            data-tier="building"
            data-id={b.id}
            data-kind="building"
            data-tone={state}
            className="map-label map-label-house map-tier-label focus-ring"
            onClick={() => (home !== undefined ? onOpenHouse(home.id) : choose({ kind: 'building', id: b.id }))}
            aria-label={`${label}: ${t(`nodeState.${state}`)} · ${t(`conn.${b.connectivity}`)}${home === undefined ? '' : ` · ${t('map.tier.openHome')}`}`}
          >
            <span className="map-label-icon" aria-hidden="true">
              <Icon className="size-3" />
            </span>
            <span>{label}</span>
            <span className="map-label-load">{home === undefined ? t(`conn.${b.connectivity}`) : t(`nodeState.${state}`)}</span>
          </button>
        );
      });
    return (
      <>
        {poste}
        {buildings}
      </>
    );
  };

  if (failed) {
    return (
      <div className="mx-auto max-w-2xl p-4">
        <InlineAlert tone="ai_anomaly">{t('map.webglUnavailable')}</InlineAlert>
        <div className="mt-3">{viewSwitch}</div>
      </div>
    );
  }

  const hoverGovNode = tierHover?.target.kind === 'governorate' ? snapshot.nodes[tierHover.target.id] : undefined;
  /* Effective status per governorate: tier roll-up worsened by the live snapshot state (the rule the 3D surfaces use). */
  const effGov = new Map<NodeId, TierStatus>();
  for (const zone of overview?.dispatchRegions ?? []) {
    for (const [id, status] of Object.entries(zone.governorateStatus)) {
      const live = snapshot.nodes[id];
      effGov.set(id, live === undefined ? status : worstTierStatus(status, tierStatusOfNodeState(live.state)));
    }
  }
  const zoneTone = (zone: { readonly governorateIds: readonly NodeId[] }): TierStatus => rollUpTierStatus(zone.governorateIds.map((id) => effGov.get(id) ?? 'nominal'));
  const hoverGovId = tierHover?.target.kind === 'governorate' ? tierHover.target.id : null;
  const regionList = (zoneData ?? lastZone)?.governorates;
  const govSummary = hoverGovId === null ? undefined : regionList?.find((g) => g.governorateId === hoverGovId);

  /** Practical hover card for region, governorate and delegation territories (typed aggregates only). */
  const zoneCard = () => {
    const govTone = (id: NodeId, fallback: TierStatus) => effGov.get(id) ?? fallback;
    if (tierHover === null) return null;
    const { target, x, y } = tierHover;
    const frame = { x, y, width: size.width, height: size.height };
    if (target.kind === 'dispatch') {
      const zone = overview?.dispatchRegions.find((z) => z.id === target.id);
      if (zone === undefined) return null;
      return <ZoneCard {...frame} title={t(`dispatch.${zone.id}`)} status={zoneTone(zone)} childLabel={t('map.hc.governorates', { count: zone.governorateIds.length })} childStatus={countStatuses(zone.governorateIds.map((id) => govTone(id, 'nominal')))} metrics={zone.metrics} drillable />;
    }
    if (target.kind === 'governorate') {
      if (govSummary === undefined) return null;
      return <ZoneCard {...frame} title={place(govSummary.name)} status={govTone(govSummary.governorateId, govSummary.status)} childLabel={t('map.hc.delegations', { count: govSummary.counts.delegations })} childStatus={govSummary.childStatus} metrics={govSummary.metrics} drillable />;
    }
    if (target.kind === 'delegation') {
      const d = govData?.delegations.find((x2) => x2.id === target.id);
      if (d === undefined) return null;
      return <ZoneCard {...frame} title={place(d.name)} status={d.status} childLabel={t('map.hc.sectors', { count: d.sectorCount })} childStatus={d.childStatus} metrics={d.metrics} drillable />;
    }
    return null;
  };
  const counts = focus.stateCounts;

  return (
    <div className="map-stage" data-tier-level={tier.level}>
      <div ref={viewportRef} dir="ltr" className="map-viewport" role="application" aria-label={t('map.aria')} aria-describedby="map-help" tabIndex={0}>
        {!ready && (
          <div className="map-loading" role="status">
            <span className="sr-only">{t('map.loading')}</span>
          </div>
        )}
      </div>
      <p id="map-help" className="sr-only">
        {help}
      </p>

      {/* Labels positioned and faded by the scene each frame. */}
      <div ref={labelLayerRef} dir="ltr" className="map-labels">
        {tierLabels()}
      </div>

      {/* HUD: breadcrumb + level (left), search + view + legend (right). */}
      <div className="map-hud-row">
        {mobile && !hudOpen ? (
          <button type="button" className="map-hud map-hud-chip focus-ring" aria-expanded={false} aria-controls="map-hud-panel" onClick={() => setHudOpen(true)}>
            <span className="min-w-0 truncate font-semibold text-ink">{tierPath[tierPath.length - 1]?.name ?? ''}</span>
            {overview !== undefined && overview.metrics.activeIncidents > 0 && <span className="shrink-0 text-xs font-medium text-danger-ink">{incidentCountLabel(t, overview.metrics.activeIncidents)}</span>}
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" />
            <span className="sr-only">{t('map.hud.expand')}</span>
          </button>
        ) : (
        <div id="map-hud-panel" className="map-hud min-w-0 max-w-full px-2 py-1 sm:max-w-[60%]">
          {mobile && (<button type="button" className="map-hud-collapse focus-ring" aria-expanded onClick={() => setHudOpen(false)}><ChevronUp aria-hidden="true" className="size-4" /><span className="sr-only">{t('map.hud.collapse')}</span></button>)}
          <GridBreadcrumbs path={tierPath} onSelect={(id) => go(truncateTier(tier, Number(id.replace('tier:', '')) as TierLevel))} />
          <ol className="flex items-center gap-1.5 px-2 pb-1 text-xs" aria-label={t('map.levelLabel')}>
            {TIER_STEPS.map((key, index) => (
              <li key={key} className="flex items-center gap-1.5" aria-current={index + 1 === tier.level ? 'step' : undefined}>
                {index > 0 && <span aria-hidden="true" className="h-px w-2 bg-line-strong" />}
                <span className={cn('map-level', index + 1 === tier.level && 'is-active')}>{t(key)}</span>
              </li>
            ))}
          </ol>
          {tier.level === 1 ? (
            <NationalStrip overview={overview} regionStatuses={(overview?.dispatchRegions ?? []).map(zoneTone)} />
          ) : (
            <dl className="map-stats numeric">
              {tierStats().map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        )}
        <div className="map-hud-right">
          <div className="relative flex w-full flex-wrap items-start justify-end gap-2 sm:w-auto">
            <div className="map-hud min-w-0 basis-full p-1 sm:basis-auto sm:flex-none">{search}</div>
            <div className="map-hud p-1">{viewSwitch}</div>
            <button
              type="button"
              className={cn('map-hud map-ctrl-lg focus-ring', legendOpen && 'is-active')}
              aria-expanded={legendOpen}
              aria-controls="map-legend"
              aria-label={t('map.legendToggle')}
              title={t('map.legendToggle')}
              onClick={() => setLegendOpen((open) => !open)}
            >
              {legendOpen ? <X aria-hidden="true" className="size-4" /> : <Layers aria-hidden="true" className="size-4" />}
            </button>
          </div>
          {legendOpen && (
            <div id="map-legend" className="map-hud map-legend animate-fade-in">
              <p className="text-sm font-semibold text-ink">{focus.level === 'country' ? t('grid.countryName') : place(focus.name)}</p>
              <p className="text-xs text-ink-muted numeric">
                {t('grid.homesCount', { count: focus.houseCount })} · {focus.totalLoadKw === null ? t('common.noData') : t('unit.kwValue', { value: fmt.number(focus.totalLoadKw, 1) })}
              </p>
              <div className="mt-3">
                <Switch checked={flatRelief} onChange={setFlatRelief} label={t('map.relief.flatten')} description={`${t('map.relief.legend')}. ${t('map.relief.hint')}`} />
              </div>
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-subtle">{t('grid.legend')}</p>
              <p className="text-xs text-ink-muted">{t('map.filterHint')}</p>
              <ul className="mt-2 space-y-1">
                {NODE_STATES.map((state) => {
                  const Icon = NODE_STATE_SPEC[state].icon;
                  const pressed = filter?.has(state) === true;
                  return (
                    <li key={state}>
                      <button type="button" aria-pressed={pressed} className={cn('map-filter focus-ring', pressed && 'is-active', filter !== null && !pressed && 'is-muted')} onClick={() => toggleState(state)}>
                        <span data-tone={state} className="map-label-icon" aria-hidden="true">
                          <Icon className="size-3" />
                        </span>
                        <span className="flex-1 text-start">{t(`nodeState.${state}`)}</span>
                        <span className="numeric text-ink-muted">{counts[state]}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {filter !== null && (
                <button type="button" className="mt-1 min-h-9 rounded-md px-2 text-xs font-medium text-primary hover:bg-primary-soft focus-ring" onClick={() => setFilter(null)}>
                  {t('map.filterClear')}
                </button>
              )}
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-subtle">{t('map.status.title')}</p>
              <ul className="mt-1.5 space-y-1.5 text-xs text-ink-muted">
                {TIER_STATUSES.map((status) => (
                  <li key={status} className="flex items-start gap-2" title={t(`map.status.${status}.hint`)}>
                    <StatusDot status={status} />
                    <span>
                      <span className="font-medium text-ink">{t(`map.status.${status}`)}</span> — {t(`map.status.${status}.hint`)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-subtle">{t('map.tier.title')}</p>
              <ul className="mt-1.5 space-y-1.5 text-xs text-ink-muted">
                {(['smart_ami', 'legacy_electrified', 'unconnected'] as const).map((status) => (
                  <li key={status} className="flex items-start gap-2" title={t(`conn.${status}.hint`)}>
                    <ConnDot status={status} />
                    <span>
                      <span className="font-medium text-ink">{t(`conn.${status}`)}</span> — {t(`conn.${status}.hint`)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-subtle">{t('map.networkTitle')}</p>
              <ul className="mt-1.5 space-y-1.5 text-xs text-ink-muted">
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-regions" aria-hidden="true" />
                  {t('map.keyRegions')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-hv" aria-hidden="true" />
                  {t('map.tier.keyBackbone')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-border" aria-hidden="true" />
                  {t('map.keyBorder')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-yard" aria-hidden="true" />
                  {t('map.keyPosteSource')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-mv" aria-hidden="true" />
                  {t('map.keyMv')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-kiosk" aria-hidden="true" />
                  {t('map.keyPosteMtBt')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-lv" aria-hidden="true" />
                  {t('map.keyLv')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-meter" aria-hidden="true" />
                  {t('map.keyMeter')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-solar" aria-hidden="true" />
                  {t('map.keySolar')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-beacon" aria-hidden="true" />
                  {t('map.keyBeacon')}
                </li>
              </ul>
            </div>
          )}
          {/* Collapsed while the legend is open so the two panels never overlap. */}
          <UrgentIncidents snapshot={snapshot} open={incidentsOpen && !legendOpen} onToggle={toggleIncidents} onLocate={locateIncident} />
        </div>
      </div>

      {/* Camera controls. */}
      <div className="map-hud map-controls" role="group" aria-label={t('map.controls')}>
        {tier.level > 1 && (
          <button type="button" className="map-ctrl focus-ring" aria-label={t('map.stepOut')} title={t('map.stepOut')} onClick={stepOut}>
            <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
          </button>
        )}
        <button type="button" className="map-ctrl focus-ring" aria-label={t('grid.zoomIn')} title={t('grid.zoomIn')} onClick={() => sceneRef.current?.zoomBy(0.55)}>
          <Plus aria-hidden="true" className="size-4" />
        </button>
        <button type="button" className="map-ctrl focus-ring" aria-label={t('grid.zoomOut')} title={t('grid.zoomOut')} onClick={() => sceneRef.current?.zoomBy(1.8)}>
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <button
          type="button"
          className="map-ctrl focus-ring"
          aria-label={flat ? t('map.view3d') : t('map.view2d')}
          title={flat ? t('map.view3d') : t('map.view2d')}
          onClick={() => {
            sceneRef.current?.setFlat(!flat);
            setFlat(!flat);
          }}
        >
          {flat ? <Box aria-hidden="true" className="size-4" /> : <Square aria-hidden="true" className="size-4" />}
        </button>
        <button type="button" className="map-ctrl focus-ring" aria-label={t('grid.resetView')} title={t('grid.resetView')} onClick={() => go(TIER_ROOT)}>
          <Home aria-hidden="true" className="size-4" />
        </button>
      </div>

      {/* Honesty note (bottom-left) and source badge (bottom-right). */}
      <div className="map-hud map-note">
        <p>{tier.level === 1 ? t('map.noteCountry') : tier.level === 5 ? t('map.tier.noteBuildings', { count: secData?.sector.buildingCount ?? 0 }) : t('map.tier.note')}</p>
        {tier.level === 5 && (
          <p className="mt-1 flex items-center gap-1">
            <Sun aria-hidden="true" className="size-3" />
            {t('map.solarRoof')}
          </p>
        )}
        <p className="mt-1 text-ink-subtle max-lg:hidden">{help}</p>
      </div>
      <p className="map-hud map-badge">{t('map.sourceBadge')}</p>

      {tierHover !== null && hoverEnabled && (tierHover.target.kind === 'sector' || tierHover.target.kind === 'building') && (
        <TierCard hover={tierHover} delData={delData} secData={secData} located={located} snapshot={snapshot} width={size.width} height={size.height} />
      )}
      {hoverEnabled && zoneCard()}
      {tierHover !== null && hoverEnabled && hoverGovNode !== undefined && govSummary === undefined && <NodeHoverCard node={hoverGovNode} snapshot={snapshot} x={tierHover.x} y={tierHover.y} width={size.width} height={size.height} />}
    </div>
  );
}
