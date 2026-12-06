/**
 * Supervisor grid map: a full-bleed, sculptural 3D model of Tunisia only
 * (Three.js, lazy chunk) with semantic zoom: National → Governorate → Street.
 * Wheel/pinch and clicks move between levels in both directions; the
 * breadcrumb follows the camera. Only translucent glass HUD floats over the
 * canvas, including the Urgent Incidents overlay on the right edge. Labels are
 * rendered once per data change and positioned by the scene via direct DOM
 * transforms (no React work during camera motion). Colours come from CSS
 * tokens (mapTheme.ts), places from the snapshot.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeft, Box, Home, Layers, Minus, Plus, Square, Sun, X, Zap } from 'lucide-react';
import type { AreaNode, BreadcrumbItem, ConnectivityStatus, DelegationDetail, GovernorateDetail, GridSnapshot, HouseNode, NationalOverview, NodeId, NodeState, SectorStreetView } from '@/types';
import { DISPATCH_REGION_IDS, NODE_STATES } from '@/types';
import { useDataQuery } from '@/hooks/useDataQuery';
import { MOBILE_QUERY } from '@/hooks/useMediaQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { InlineAlert } from '@/components/ui/Feedback';
import { NODE_STATE_SPEC } from '@/components/ui/tones';
import { GridBreadcrumbs } from '../grid/GridPanels';
import { NodeHoverCard, useClampedPosition } from '../grid/NodeHoverCard';
import type { GridScene, SceneHit } from './gridScene';
import { GOVERNORATE_KEY_BY_ISO, MAP_LEVELS, TIER_ROOT, tierParent, type MapLevel, type TierLevel, type TierState, type TierTarget } from './mapMeta';
import { prefersReducedMotion, readMapPalette } from './mapTheme';
import { UrgentIncidents, type UrgentIncident } from './UrgentIncidents';

interface Hover {
  readonly hit: SceneHit;
  readonly x: number;
  readonly y: number;
}

interface TunisiaGridMapProps {
  readonly snapshot: GridSnapshot;
  readonly focus: AreaNode;
  readonly path: readonly BreadcrumbItem[];
  readonly selectedHouseId: NodeId | null;
  readonly onFocus: (nodeId: NodeId) => void;
  readonly onOpenHouse: (nodeId: NodeId) => void;
  /** Closes the opened home (the incident street view) and returns to the ladder. */
  readonly onCloseHouse: () => void;
  /** Focus an incident target: its area becomes the focus and a home opens in the drawer. */
  readonly onLocate: (nodeId: NodeId) => void;
  readonly viewSwitch: ReactNode;
  readonly search: ReactNode;
  readonly hoverEnabled: boolean;
  readonly help: string;
}

function DimCard({ name, x, y, width, height }: { readonly name: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number }) {
  const { t } = useT();
  const { ref, style } = useClampedPosition(x, y, width, height);
  return (
    <div ref={ref} role="tooltip" className="map-hover-card pointer-events-none absolute z-20 rounded-lg px-3 py-2 text-sm surface-glass" style={style}>
      <p className="font-semibold text-ink">{name}</p>
      <p className="text-xs text-ink-muted">{t('grid.notMonitored')}</p>
    </div>
  );
}

const ALERTING: ReadonlySet<NodeState> = new Set(['ai_anomaly', 'confirmed_fault', 'power_off', 'under_investigation']);
const TIER_STEPS = ['map.tier.national', 'map.tier.zone', 'map.tier.governorate', 'map.tier.delegation', 'map.tier.street'] as const;

interface TierCardProps {
  readonly hover: { readonly target: TierTarget; readonly x: number; readonly y: number };
  readonly snapshot: GridSnapshot;
  readonly govData: GovernorateDetail | undefined;
  readonly delData: DelegationDetail | undefined;
  readonly secData: SectorStreetView | undefined;
  readonly overview: NationalOverview | undefined;
  readonly width: number;
  readonly height: number;
}

/** Hover summary for ladder targets (dispatch zone, governorate, delegation, sector, building). */
function TierCard({ hover, snapshot, govData, delData, secData, overview, width, height }: TierCardProps) {
  const { t, fmt, place } = useT();
  const { ref, style } = useClampedPosition(hover.x, hover.y, width, height);
  const { target } = hover;
  let title = '';
  let status: ConnectivityStatus | null = null;
  const lines: string[] = [];
  if (target.kind === 'dispatch') {
    const zone = overview?.dispatchRegions.find((z) => z.id === target.id);
    title = zone === undefined ? '' : t(`dispatch.${zone.id}`);
    if (zone !== undefined) lines.push(t('map.tier.counts', { delegations: zone.counts.delegations, sectors: zone.counts.sectors, buildings: fmt.number(zone.counts.buildings, 0) }));
  } else if (target.kind === 'governorate') {
    const node = snapshot.nodes[target.id];
    title = place(node?.name ?? '');
    if (node !== undefined && node.level !== 'house') lines.push(t('grid.homesCount', { count: node.houseCount }));
  } else if (target.kind === 'delegation') {
    const d = govData?.delegations.find((x) => x.id === target.id);
    title = place(d?.name ?? '');
    status = d?.connectivity ?? null;
    if (d !== undefined) lines.push(t('map.tier.counts', { delegations: 1, sectors: d.sectorCount, buildings: d.buildingCount }));
  } else if (target.kind === 'sector') {
    const sec = delData?.sectors.find((x) => x.id === target.id);
    title = sec?.name ?? '';
    status = sec?.connectivity ?? null;
    if (sec !== undefined) {
      lines.push(`${t('map.tier.buildings')}: ${sec.buildingCount} · ${t('unit.kvaValue', { value: sec.transformer.ratingKva })} · ${sec.transformer.loadPct} %`);
      lines.push(`${t('map.tier.pv')}: ${t('unit.kwValue', { value: fmt.number(sec.pvExportKw, 1) })} · ${t('map.tier.faults')}: ${sec.activeFaults}`);
    }
  } else {
    const b = secData?.buildings.find((x) => x.id === target.id);
    title = b?.name ?? '';
    status = b?.connectivity ?? null;
    if (b !== undefined) {
      lines.push(`${t(`building.${b.kind}`)} · ${t('map.tier.floors', { count: b.floors })}`);
      lines.push(b.loadKw === null ? t('map.tier.noMeter') : `${t('unit.kwValue', { value: fmt.number(b.loadKw, 1) })}${b.pvKwp === null ? '' : ` · PV ${fmt.number(b.pvKwp, 1)} kWp`}`);
    }
  }
  return (
    <div ref={ref} role="tooltip" className="map-hover-card pointer-events-none absolute z-20 max-w-64 rounded-lg px-3 py-2 text-sm surface-glass" style={style}>
      <p className="flex items-center gap-1.5 font-semibold text-ink">
        {status !== null && <ConnDot status={status} />}
        {title}
      </p>
      {status !== null && <p className="text-xs text-ink-muted">{t(`conn.${status}`)}</p>}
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

export function TunisiaGridMap({ snapshot, focus, path, selectedHouseId, onFocus, onOpenHouse, onCloseHouse, onLocate, viewSwitch, search, hoverEnabled, help }: TunisiaGridMapProps) {
  const { t, fmt, place } = useT();
  const viewportRef = useRef<HTMLDivElement>(null);
  const labelLayerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GridScene | null>(null);
  const cameraFocusRef = useRef<NodeId | null>(snapshot.rootId);
  const flownHouseRef = useRef<NodeId | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [level, setLevel] = useState<MapLevel>('country');
  const [flat, setFlat] = useState(false);
  const [hover, setHover] = useState<Hover | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  // Open by default on desktop; a compact pill on phones so the map stays visible.
  const [incidentsOpen, setIncidentsOpen] = useState(() => !window.matchMedia(MOBILE_QUERY).matches);
  const [filter, setFilter] = useState<ReadonlySet<NodeState> | null>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });

  const latest = useRef({ snapshot, focus, onFocus, onOpenHouse, onCloseHouse });
  latest.current = { snapshot, focus, onFocus, onOpenHouse, onCloseHouse };

  /* Five-level ladder: national → dispatch zone → governorate → delegation → sector street view. */
  const legacy = selectedHouseId !== null;
  const [tier, setTierState] = useState<TierState>(TIER_ROOT);
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const [tierHover, setTierHover] = useState<{ readonly target: TierTarget; readonly x: number; readonly y: number } | null>(null);
  const [selectedBuilding, setSelectedBuilding] = useState<NodeId | null>(null);
  const overviewQuery = useDataQuery('tier-overview', (s) => s.getNationalOverview());
  const overview = overviewQuery.data;
  const zoneQuery = useDataQuery(`tier-zone:${tier.dispatchId ?? ''}`, (s) => s.getRegionDetail(tier.dispatchId ?? 'grand_tunis'), { enabled: tier.level === 2 && tier.dispatchId !== null });
  const govQuery = useDataQuery(`tier-gov:${tier.governorateId ?? ''}`, (s) => s.getGovernorateDetail(tier.governorateId ?? ''), { enabled: tier.level >= 3 && tier.governorateId !== null });
  const delQuery = useDataQuery(`tier-del:${tier.delegationId ?? ''}`, (s) => s.getDelegationDetail(tier.delegationId ?? ''), { enabled: tier.level >= 4 && tier.delegationId !== null });
  const secQuery = useDataQuery(`tier-sec:${tier.sectorId ?? ''}`, (s) => s.getSectorStreetView(tier.sectorId ?? ''), { enabled: tier.level >= 5 && tier.sectorId !== null });
  const govData = tier.level >= 3 && govQuery.data?.governorate.governorateId === tier.governorateId ? govQuery.data : undefined;
  const delData = tier.level >= 4 && govData !== undefined && delQuery.data?.delegation.id === tier.delegationId ? delQuery.data : undefined;
  const secData = tier.level >= 5 && delData !== undefined && secQuery.data?.sector.id === tier.sectorId ? secQuery.data : undefined;
  const zoneOf = (regionId: NodeId) => overview?.dispatchRegions.find((zone) => zone.governorateIds.includes(regionId))?.id ?? null;

  /** Moves on the ladder and keeps the route focus (list view, breadcrumbs elsewhere) in step. */
  const go = (next: TierState) => {
    setTierState(next);
    setSelectedBuilding(null);
    setTierHover(null);
    const { snapshot: snap, focus: current, onFocus: focusNode } = latest.current;
    const wanted = next.level >= 4 && next.delegationId !== null && snap.nodes[next.delegationId] !== undefined ? next.delegationId : next.level >= 3 ? next.governorateId : snap.rootId;
    if (wanted !== null && wanted !== current.id) focusNode(wanted);
  };

  const choose = (target: TierTarget) => {
    const now = tierRef.current;
    if (target.kind === 'dispatch') {
      const zone = DISPATCH_REGION_IDS.find((id) => id === target.id);
      if (zone !== undefined) go({ level: 2, dispatchId: zone, governorateId: null, delegationId: null, sectorId: null });
    } else if (target.kind === 'governorate') go({ level: 3, dispatchId: now.dispatchId ?? zoneOf(target.id), governorateId: target.id, delegationId: null, sectorId: null });
    else if (target.kind === 'delegation') go({ ...now, level: 4, delegationId: target.id, sectorId: null });
    else if (target.kind === 'sector') go({ ...now, level: 5, sectorId: target.id });
    else setSelectedBuilding((current) => (current === target.id ? null : target.id));
  };

  const stepOut = () => {
    if (legacy) latest.current.onCloseHouse();
    else if (tierRef.current.level > 1) go(tierParent(tierRef.current));
  };
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  const stepOutRef = useRef(stepOut);
  stepOutRef.current = stepOut;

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
              onLevel: setLevel,
              onSettle: (id) => {
                cameraFocusRef.current = id;
                if (id !== latest.current.focus.id) latest.current.onFocus(id);
              },
              // Called only when the hovered target changes (never per frame or per mouse move).
              onHover: (hit, x, y) => setHover(hit === null ? null : { hit, x, y }),
              onPick: (hit) => {
                const { snapshot: snap, focus: current } = latest.current;
                const node = hit.nodeId === null ? undefined : snap.nodes[hit.nodeId];
                if (node === undefined) return;
                setHover(null);
                if (node.level === 'house') latest.current.onOpenHouse(node.id);
                else if (node.id === current.id) scene?.flyTo(node.id);
                else latest.current.onFocus(node.id);
              },
              onBackdrop: () => stepOutRef.current(),
              onTierPick: (target) => {
                setHover(null);
                chooseRef.current(target);
              },
              onTierHover: (target, x, y) => setTierHover(target === null ? null : { target, x, y }),
            },
            prefersReducedMotion(),
          );
        } catch {
          setFailed(true);
          return;
        }
        sceneRef.current = scene;
        // A fresh scene starts on the national view: let the effects below re-sync it.
        cameraFocusRef.current = latest.current.snapshot.rootId;
        flownHouseRef.current = null;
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

  // Ladder state → scene (legacy incident street view owns the camera while a home is open).
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null || !ready) return;
    scene.setLegacy(legacy);
    scene.setTier(tier);
  }, [tier, legacy, ready]);

  // Lazy tier data → scene: governorate tiles, delegation sectors, street patch (disposed when leaving).
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null || !ready) return;
    scene.setGovernorateDetail(govData ?? null);
    scene.setDelegationDetail(delData ?? null);
    scene.setSectorView(secData ?? null);
  }, [govData, delData, secData, ready]);

  useEffect(() => sceneRef.current?.setSelectedBuilding(selectedBuilding), [selectedBuilding, secData, ready]);

  // Route focus changed elsewhere (search, list, incident locate, breadcrumbs): bring the ladder with it.
  useEffect(() => {
    if (overview === undefined) return;
    const now = tierRef.current;
    if (focus.level === 'country') {
      if (now.level >= 3) setTierState(TIER_ROOT);
    } else if (focus.level === 'region') {
      if (now.governorateId !== focus.id || now.level < 3) setTierState({ level: 3, dispatchId: zoneOf(focus.id), governorateId: focus.id, delegationId: null, sectorId: null });
    } else if (focus.level === 'neighborhood' && focus.parentId !== null) {
      if (now.delegationId !== focus.id || now.level < 4) setTierState({ level: 4, dispatchId: zoneOf(focus.parentId), governorateId: focus.parentId, delegationId: focus.id, sectorId: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus.id, overview]);

  // Breadcrumb / search / list → legacy camera (unless the camera itself chose this focus).
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null || !ready) return;
    scene.setFocus(focus.id);
    if (legacy && focus.id !== cameraFocusRef.current) {
      cameraFocusRef.current = focus.id;
      scene.flyTo(focus.id);
    }
  }, [focus.id, ready, legacy]);

  // Selected house: highlight and glide to it.
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null || !ready) return;
    scene.setSelectedHouse(selectedHouseId);
    if (selectedHouseId !== null && selectedHouseId !== flownHouseRef.current) scene.flyTo(selectedHouseId);
    flownHouseRef.current = selectedHouseId;
  }, [selectedHouseId, ready]);

  useEffect(() => sceneRef.current?.setStateFilter(filter), [filter, ready]);
  useEffect(() => {
    sceneRef.current?.setHoverEnabled(hoverEnabled);
    if (!hoverEnabled) {
      setHover(null);
      setTierHover(null);
    }
  }, [hoverEnabled, ready]);
  // Re-read and measure labels after any render that may have changed them (data, language).
  useLayoutEffect(() => sceneRef.current?.refreshLabels());

  const regions = useMemo(() => Object.values(snapshot.nodes).filter((node): node is AreaNode => node.level === 'region'), [snapshot]);
  const hoods = useMemo(() => Object.values(snapshot.nodes).filter((node): node is AreaNode => node.level === 'neighborhood'), [snapshot]);
  // Street level labels only alerting / incident homes (and the selected one); the scene scopes them to the focused district.
  const streetHouses = useMemo(
    () =>
      Object.values(snapshot.nodes).filter(
        (node): node is HouseNode => node.level === 'house' && (node.id === selectedHouseId || node.activeIncidentId !== null || node.state !== 'normal' && node.state !== 'prosumer_exporting'),
      ),
    [snapshot, selectedHouseId],
  );

  const activate = (nodeId: NodeId) => {
    const node = snapshot.nodes[nodeId];
    if (node === undefined) return;
    if (node.level === 'house') onOpenHouse(node.id);
    else if (node.id === focus.id) sceneRef.current?.flyTo(node.id);
    else onFocus(node.id);
  };

  const locateIncident = (item: UrgentIncident) => {
    setHover(null);
    // Fly first (focus + selected house effects), then pulse the home's circuit once its street is built.
    onLocate(item.target);
    if (item.target === selectedHouseId) sceneRef.current?.flyTo(item.target);
    sceneRef.current?.pulseCircuit(item.target);
  };

  const toggleIncidents = () => {
    if (legendOpen) {
      setLegendOpen(false);
      setIncidentsOpen(true);
    } else setIncidentsOpen((open) => !open);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && (legacy || tier.level > 1)) {
      event.stopPropagation();
      stepOut();
    }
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
  const tierPath: BreadcrumbItem[] = [{ nodeId: 'tier:1', name: t('grid.countryName'), level: 'country' }];
  if (tier.dispatchId !== null) tierPath.push({ nodeId: 'tier:2', name: t(`dispatch.${tier.dispatchId}`), level: 'region' });
  if (tier.governorateId !== null && tier.level >= 3) tierPath.push({ nodeId: 'tier:3', name: place(snapshot.nodes[tier.governorateId]?.name ?? ''), level: 'region' });
  if (tier.delegationId !== null && tier.level >= 4) tierPath.push({ nodeId: 'tier:4', name: place(delegationOf(tier.delegationId)?.name ?? snapshot.nodes[tier.delegationId]?.name ?? ''), level: 'neighborhood' });
  if (tier.sectorId !== null && tier.level >= 5) tierPath.push({ nodeId: 'tier:5', name: sectorOf(tier.sectorId)?.name ?? '', level: 'neighborhood' });
  const activeSectorId = tierHover?.target.kind === 'sector' ? tierHover.target.id : (delData?.sectors[0]?.id ?? null);
  const hoveredBuilding = tierHover?.target.kind === 'building' ? tierHover.target.id : null;

  const tierStats = (): { label: string; value: string }[] => {
    const counts = (c: { delegations: number; sectors: number; buildings: number }) => [
      { label: t('map.tier.delegation'), value: String(c.delegations) },
      { label: t('map.tier.sectors'), value: String(c.sectors) },
      { label: t('map.tier.buildings'), value: fmt.number(c.buildings, 0) },
    ];
    if (tier.level === 1) return [{ label: t('map.tier.zone'), value: String(overview?.dispatchRegions.length ?? 0) }, ...counts(overview?.counts ?? { delegations: 0, sectors: 0, buildings: 0 })];
    if (tier.level === 2) {
      const zone = overview?.dispatchRegions.find((z) => z.id === tier.dispatchId);
      const c = zone?.counts ?? { delegations: 0, sectors: 0, buildings: 0 };
      return [
        { label: t('map.tier.governorate'), value: String(zone?.governorateIds.length ?? 0) },
        { label: t('map.tier.zones'), value: String(zoneQuery.data?.id === tier.dispatchId ? zoneQuery.data.posteSources.length : '…') },
        { label: t('map.tier.delegation'), value: String(c.delegations) },
        { label: t('map.tier.buildings'), value: fmt.number(c.buildings, 0) },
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
      { label: t('map.stats.transformer'), value: `${sector.transformer.loadPct} % · ${t('unit.kvaValue', { value: sector.transformer.ratingKva })}` },
      { label: t('map.tier.pv'), value: t('unit.kwValue', { value: fmt.number(sector.pvExportKw, 1) }) },
      { label: t('map.tier.faults'), value: String(sector.activeFaults) },
    ];
  };

  /** Exactly the labels the current ladder level allows; the scene only positions them. */
  const tierLabels = () => {
    if (legacy) return null;
    if (tier.level === 1) {
      return (overview?.dispatchRegions ?? []).map((zone) => (
        <button key={zone.id} type="button" data-tier="dispatch" data-id={zone.id} data-kind="dispatch" className="map-label map-tier-label focus-ring" onClick={() => choose({ kind: 'dispatch', id: zone.id })} aria-label={t('map.tier.zoneAria', { name: t(`dispatch.${zone.id}`), count: zone.governorateIds.length })}>
          {t(`dispatch.${zone.id}`)}
        </button>
      ));
    }
    if (tier.level === 2) {
      const members = overview?.dispatchRegions.find((zone) => zone.id === tier.dispatchId)?.governorateIds ?? [];
      return members.map((id) => {
        const node = snapshot.nodes[id];
        if (node === undefined) return null;
        return (
          <button key={id} type="button" data-tier="governorate" data-id={id} data-kind="governorate" data-tone={node.state} className="map-label map-tier-label focus-ring" onClick={() => choose({ kind: 'governorate', id })} aria-label={t('map.tier.open', { name: place(node.name) })}>
            <span data-tone={node.state} className="map-label-dot" aria-hidden="true" />
            {place(node.name)}
          </button>
        );
      });
    }
    if (tier.level === 3) {
      return (govData?.delegations ?? []).map((d) => (
        <button key={d.id} type="button" data-tier="delegation" data-id={d.id} data-kind="delegation" className="map-label map-tier-label focus-ring" onClick={() => choose({ kind: 'delegation', id: d.id })} aria-label={`${t('map.tier.open', { name: place(d.name) })} · ${t(`conn.${d.connectivity}`)}`}>
          <ConnDot status={d.connectivity} />
          {place(d.name)}
          <span className="map-label-load">{t(`conn.${d.connectivity}.short`)}</span>
        </button>
      ));
    }
    if (tier.level === 4) {
      const sectors = delData?.sectors ?? [];
      const active = sectors.find((sector) => sector.id === activeSectorId);
      return (
        <>
          {sectors.map((sector) => (
            <button key={sector.id} type="button" data-tier="sector" data-id={sector.id} data-kind="sector" className="map-label map-tier-label focus-ring" onClick={() => choose({ kind: 'sector', id: sector.id })} aria-label={`${t('map.tier.open', { name: sector.name })} · ${t(`conn.${sector.connectivity}`)}`}>
              <ConnDot status={sector.connectivity} />
              {t('map.tier.sectorLabel', { name: sector.name, pct: sector.connectivity === 'unconnected' ? '–' : sector.transformer.loadPct })}
            </button>
          ))}
          {active === undefined || active.connectivity === 'unconnected' ? null : (
            <button key={`${active.id}:poste`} type="button" data-tier="poste" data-id={active.id} data-kind="poste" tabIndex={-1} className="map-label map-label-station map-tier-label focus-ring" onClick={() => choose({ kind: 'sector', id: active.id })} aria-label={t('map.tier.open', { name: active.transformer.name })}>
              <Zap aria-hidden="true" className="size-3" />
              {t('map.tier.posteLabel', { name: active.transformer.name, kva: active.transformer.ratingKva, pct: active.transformer.loadPct })}
            </button>
          )}
        </>
      );
    }
    return (secData?.buildings ?? [])
      .filter((b) => b.id === selectedBuilding || b.id === hoveredBuilding || ALERTING.has(b.state))
      .map((b) => (
        <button key={b.id} type="button" data-tier="building" data-id={b.id} data-kind="building" data-tone={b.state} className="map-label map-label-house map-tier-label focus-ring" onClick={() => choose({ kind: 'building', id: b.id })} aria-label={`${b.name}: ${t(`nodeState.${b.state}`)}`}>
          <ConnDot status={b.connectivity} />
          {b.name}
        </button>
      ));
  };

  if (failed) {
    return (
      <div className="mx-auto max-w-2xl p-4">
        <InlineAlert tone="ai_anomaly">{t('map.webglUnavailable')}</InlineAlert>
        <div className="mt-3">{viewSwitch}</div>
      </div>
    );
  }

  const hoverNode = hover?.hit.nodeId === null || hover === null ? undefined : snapshot.nodes[hover.hit.nodeId];
  const dimKey = hover !== null && hover.hit.nodeId === null && hover.hit.iso !== null ? GOVERNORATE_KEY_BY_ISO[hover.hit.iso] : undefined;
  const counts = focus.stateCounts;

  return (
    <div className="map-stage" data-level={level} onKeyDown={onKeyDown}>
      <div ref={viewportRef} className="map-viewport" role="application" aria-label={t('map.aria')} aria-describedby="map-help" tabIndex={0}>
        {!ready && (
          <div className="map-loading" role="status">
            <span className="sr-only">{t('map.loading')}</span>
          </div>
        )}
      </div>
      <p id="map-help" className="sr-only">
        {help}
      </p>

      {/* Labels positioned by the scene each frame. */}
      <div ref={labelLayerRef} className="map-labels">
        {regions.map((node) => (
          <button
            key={node.id}
            type="button"
            data-node={node.id}
            data-show="country"
            className="map-label focus-ring"
            onClick={() => activate(node.id)}
            aria-label={t('grid.nodeAriaArea', { name: place(node.name), state: t(`nodeState.${node.state}`), count: node.houseCount })}
          >
            <span data-tone={node.state} className="map-label-dot" aria-hidden="true" />
            {place(node.name)}
          </button>
        ))}
        {regions.map((node) =>
          node.feeder === undefined ? null : (
            <button
              key={`${node.id}:station`}
              type="button"
              data-node={node.id}
              data-show="region"
              data-anchor="station"
              className="map-label map-label-station focus-ring"
              tabIndex={-1}
              onClick={() => activate(node.id)}
              aria-label={t('map.substationLabel', { name: place(node.feeder.substationName) })}
            >
              <Zap aria-hidden="true" className="size-3" />
              {t('map.substationLabel', { name: place(node.feeder.substationName) })}
            </button>
          ),
        )}
        {hoods.map((node) => {
          const Icon = NODE_STATE_SPEC[node.state].icon;
          const load = node.totalLoadKw === null ? t('common.noData') : t('unit.kwValue', { value: fmt.number(node.totalLoadKw, 0) });
          return (
            <button
              key={node.id}
              type="button"
              data-node={node.id}
              data-show="region"
              data-tone={node.state}
              className="map-label map-label-hood focus-ring"
              onClick={() => activate(node.id)}
              aria-label={t('map.delegationAria', { name: place(node.name), state: t(`nodeState.${node.state}`), load, count: node.houseCount })}
            >
              <span className="map-label-icon" aria-hidden="true">
                <Icon className="size-3" />
              </span>
              <span>{place(node.name)}</span>
              <span className="map-label-load numeric">{load}</span>
            </button>
          );
        })}
        {/* Street level: the focused district's transformer hub, then its alerting homes. */}
        {hoods.map((node) => (
          <button
            key={`${node.id}:hub`}
            type="button"
            data-node={node.id}
            data-show="neighborhood"
            data-anchor="hub"
            className="map-label map-label-station focus-ring"
            tabIndex={-1}
            onClick={() => activate(node.id)}
            aria-label={place(node.name)}
          >
            <Zap aria-hidden="true" className="size-3" />
            {place(node.name)}
            {node.transformer === undefined ? null : <span className="map-label-load numeric">{t('unit.kvaValue', { value: node.transformer.ratingKva })}</span>}
          </button>
        ))}
        {streetHouses.map((node) => (
          <button
            key={`${node.id}:house`}
            type="button"
            data-node={node.id}
            data-show="neighborhood"
            data-anchor="house"
            data-parent={node.parentId ?? undefined}
            data-tone={node.state}
            className="map-label map-label-house focus-ring"
            tabIndex={-1}
            onClick={() => activate(node.id)}
            aria-label={`${place(node.name)}: ${t(`nodeState.${node.state}`)}`}
          >
            <span className="map-label-dot" aria-hidden="true" />
            {place(node.name)}
          </button>
        ))}
        {tierLabels()}
      </div>

      {/* HUD: breadcrumb + level (left), search + view + legend (right). */}
      <div className="map-hud-row">
        <div className="map-hud min-w-0 max-w-full px-2 py-1 sm:max-w-[60%]">
          {legacy ? <GridBreadcrumbs path={path} onSelect={onFocus} /> : <GridBreadcrumbs path={tierPath} onSelect={(id) => go(truncateTier(tier, Number(id.replace('tier:', '')) as TierLevel))} />}
          <ol className="flex items-center gap-1.5 px-2 pb-1 text-xs" aria-label={t('map.levelLabel')}>
            {legacy
              ? MAP_LEVELS.map((item, index) => (
                  <li key={item} className="flex items-center gap-1.5" aria-current={item === level ? 'step' : undefined}>
                    {index > 0 && <span aria-hidden="true" className="h-px w-3 bg-line-strong" />}
                    <span className={cn('map-level', item === level && 'is-active')}>{t(`map.level.${item}`)}</span>
                  </li>
                ))
              : TIER_STEPS.map((key, index) => (
                  <li key={key} className="flex items-center gap-1.5" aria-current={index + 1 === tier.level ? 'step' : undefined}>
                    {index > 0 && <span aria-hidden="true" className="h-px w-2 bg-line-strong" />}
                    <span className={cn('map-level', index + 1 === tier.level && 'is-active')}>{t(key)}</span>
                  </li>
                ))}
          </ol>
          {!legacy && (
            <dl className="map-stats numeric">
              {tierStats().map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {legacy && focus.level === 'neighborhood' && (
            <dl className="map-stats numeric" aria-label={t('map.stats.title', { name: place(focus.name) })}>
              <div>
                <dt>{t('map.stats.load')}</dt>
                <dd>{focus.totalLoadKw === null ? t('common.noData') : t('unit.kwValue', { value: fmt.number(focus.totalLoadKw, 1) })}</dd>
              </div>
              <div>
                <dt>{t('map.stats.households')}</dt>
                <dd>{focus.houseCount}</dd>
              </div>
              <div>
                <dt>{t('map.stats.transformer')}</dt>
                <dd>{focus.totalLoadKw === null || focus.capacityKw === null || focus.capacityKw <= 0 ? t('common.noData') : `${fmt.percent((focus.totalLoadKw / focus.capacityKw) * 100, 0)}${focus.transformer === undefined ? '' : ` · ${t('unit.kvaValue', { value: focus.transformer.ratingKva })}`}`}</dd>
              </div>
              <div>
                <dt>{t('map.stats.solar')}</dt>
                <dd>{focus.greenGenerationKw === null || focus.totalLoadKw === null || focus.totalLoadKw <= 0 ? t('common.noData') : fmt.percent((focus.greenGenerationKw / focus.totalLoadKw) * 100, 0)}</dd>
              </div>
            </dl>
          )}
        </div>
        <div className="map-hud-right">
          <div className="relative flex w-full items-start justify-end gap-2 sm:w-auto sm:flex-wrap">
            <div className="map-hud min-w-0 flex-1 p-1 sm:flex-none">{search}</div>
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
                        <span className="flex-1 text-left">{t(`nodeState.${state}`)}</span>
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
              <ul className="mt-3 space-y-1.5 border-t border-line pt-3 text-xs text-ink-muted">
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-solar" aria-hidden="true" />
                  {t('map.keySolar')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-highload" aria-hidden="true" />
                  {t('map.keyHighLoad')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-beacon" aria-hidden="true" />
                  {t('map.keyBeacon')}
                </li>
              </ul>
              {!legacy && (
                <>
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
                </>
              )}
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-subtle">{t('map.networkTitle')}</p>
              <ul className="mt-1.5 space-y-1.5 text-xs text-ink-muted">
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-hv" aria-hidden="true" />
                  {legacy ? t('map.keyHv') : t('map.tier.keyBackbone')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-mv" aria-hidden="true" />
                  {t('map.keyMv')}
                </li>
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-lv" aria-hidden="true" />
                  {t('map.keyLv')}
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
        {(legacy || tier.level > 1) && (
          <button type="button" className="map-ctrl focus-ring" aria-label={t('map.stepOut')} title={t('map.stepOut')} onClick={stepOut}>
            <ArrowLeft aria-hidden="true" className="size-4" />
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
        <button
          type="button"
          className="map-ctrl focus-ring"
          aria-label={t('grid.resetView')}
          title={t('grid.resetView')}
          onClick={() => {
            if (legacy) onCloseHouse();
            go(TIER_ROOT);
          }}
        >
          <Home aria-hidden="true" className="size-4" />
        </button>
      </div>

      {/* Honesty note (bottom-left) and source badge (bottom-right). */}
      <div className="map-hud map-note">
        <p>{legacy ? (level === 'country' ? t('map.noteCountry') : t('map.noteIllustrative')) : tier.level === 1 ? t('map.noteCountry') : tier.level === 5 ? t('map.tier.noteBuildings', { count: secData?.sector.buildingCount ?? 0 }) : t('map.tier.note')}</p>
        {(legacy ? level === 'neighborhood' : tier.level === 5) && (
          <p className="mt-1 flex items-center gap-1">
            <Sun aria-hidden="true" className="size-3" />
            {t('map.solarRoof')}
          </p>
        )}
        <p className="mt-1 text-ink-subtle max-lg:hidden">{help}</p>
      </div>
      <p className="map-hud map-badge">{t('map.sourceBadge')}</p>

      {tierHover !== null && hoverEnabled && !legacy && (
        <TierCard hover={tierHover} snapshot={snapshot} govData={govData} delData={delData} secData={secData} overview={overview} width={size.width} height={size.height} />
      )}
      {hover !== null && hoverEnabled && hoverNode !== undefined && (
        <NodeHoverCard node={hoverNode} snapshot={snapshot} x={hover.x} y={hover.y} width={size.width} height={size.height} />
      )}
      {hover !== null && hoverEnabled && hoverNode === undefined && dimKey !== undefined && (
        <DimCard name={t(dimKey)} x={hover.x} y={hover.y} width={size.width} height={size.height} />
      )}
    </div>
  );
}
