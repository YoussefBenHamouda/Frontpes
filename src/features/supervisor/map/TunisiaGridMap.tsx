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
import type { AreaNode, BreadcrumbItem, GridSnapshot, HouseNode, NodeId, NodeState } from '@/types';
import { NODE_STATES } from '@/types';
import { MOBILE_QUERY } from '@/hooks/useMediaQuery';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { InlineAlert } from '@/components/ui/Feedback';
import { NODE_STATE_SPEC } from '@/components/ui/tones';
import { GridBreadcrumbs } from '../grid/GridPanels';
import { NodeHoverCard, useClampedPosition } from '../grid/NodeHoverCard';
import type { GridScene, SceneHit } from './gridScene';
import { GOVERNORATE_KEY_BY_ISO, MAP_LEVELS, type MapLevel } from './mapMeta';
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

export function TunisiaGridMap({ snapshot, focus, path, selectedHouseId, onFocus, onOpenHouse, onLocate, viewSwitch, search, hoverEnabled, help }: TunisiaGridMapProps) {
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

  const latest = useRef({ snapshot, focus, onFocus, onOpenHouse });
  latest.current = { snapshot, focus, onFocus, onOpenHouse };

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
              onBackdrop: () => {
                const { focus: current, onFocus: focusNode } = latest.current;
                if (current.parentId !== null) focusNode(current.parentId);
              },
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

  // Data → scene, then labels.
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null || !ready) return;
    scene.setData(snapshot);
    scene.setLabelLayer(labelLayerRef.current);
  }, [snapshot, ready]);

  // Breadcrumb / search / list → camera (unless the camera itself chose this focus).
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null || !ready) return;
    scene.setFocus(focus.id);
    if (focus.id !== cameraFocusRef.current) {
      cameraFocusRef.current = focus.id;
      scene.flyTo(focus.id);
    }
  }, [focus.id, ready]);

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
    if (!hoverEnabled) setHover(null);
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
    if (event.key === 'Escape' && focus.parentId !== null) {
      event.stopPropagation();
      onFocus(focus.parentId);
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
      </div>

      {/* HUD: breadcrumb + level (left), search + view + legend (right). */}
      <div className="map-hud-row">
        <div className="map-hud min-w-0 max-w-full px-2 py-1 sm:max-w-[60%]">
          <GridBreadcrumbs path={path} onSelect={onFocus} />
          <ol className="flex items-center gap-1.5 px-2 pb-1 text-xs" aria-label={t('map.levelLabel')}>
            {MAP_LEVELS.map((item, index) => (
              <li key={item} className="flex items-center gap-1.5" aria-current={item === level ? 'step' : undefined}>
                {index > 0 && <span aria-hidden="true" className="h-px w-3 bg-line-strong" />}
                <span className={cn('map-level', item === level && 'is-active')}>{t(`map.level.${item}`)}</span>
              </li>
            ))}
          </ol>
          {focus.level === 'neighborhood' && (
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
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-subtle">{t('map.networkTitle')}</p>
              <ul className="mt-1.5 space-y-1.5 text-xs text-ink-muted">
                <li className="flex items-center gap-2">
                  <span className="map-key map-key-hv" aria-hidden="true" />
                  {t('map.keyHv')}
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
        {focus.parentId !== null && (
          <button type="button" className="map-ctrl focus-ring" aria-label={t('map.stepOut')} title={t('map.stepOut')} onClick={() => focus.parentId !== null && onFocus(focus.parentId)}>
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
          onClick={() => (focus.id === snapshot.rootId ? sceneRef.current?.flyTo(snapshot.rootId) : onFocus(snapshot.rootId))}
        >
          <Home aria-hidden="true" className="size-4" />
        </button>
      </div>

      {/* Honesty note (bottom-left) and source badge (bottom-right). */}
      <div className="map-hud map-note">
        <p>{level === 'country' ? t('map.noteCountry') : t('map.noteIllustrative')}</p>
        {level === 'neighborhood' && (
          <p className="mt-1 flex items-center gap-1">
            <Sun aria-hidden="true" className="size-3" />
            {t('map.solarRoof')}
          </p>
        )}
        <p className="mt-1 text-ink-subtle max-lg:hidden">{help}</p>
      </div>
      <p className="map-hud map-badge">{t('map.sourceBadge')}</p>

      {hover !== null && hoverEnabled && hoverNode !== undefined && (
        <NodeHoverCard node={hoverNode} snapshot={snapshot} x={hover.x} y={hover.y} width={size.width} height={size.height} />
      )}
      {hover !== null && hoverEnabled && hoverNode === undefined && dimKey !== undefined && (
        <DimCard name={t(dimKey)} x={hover.x} y={hover.y} width={size.width} height={size.height} />
      )}
    </div>
  );
}
