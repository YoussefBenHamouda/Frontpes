import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Building2, Map as MapIcon, MapPin, Maximize2, Minus, Plus } from 'lucide-react';
import type { AreaNode, GridNode, GridSnapshot, HouseNode, NodeId } from '@/types';
import { NODE_STATES } from '@/types';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/cn';
import { IconButton } from '@/components/ui/Button';
import { NODE_STATE_SPEC } from '@/components/ui/tones';
import { computeLayout, edgePath, type GraphLayout, type LayoutMode, type PositionedNode } from './layout';
import { NodeHoverCard } from './NodeHoverCard';

interface GraphCanvasProps {
  readonly snapshot: GridSnapshot;
  readonly focus: AreaNode;
  readonly mode: LayoutMode;
  readonly onDrill: (nodeId: NodeId) => void;
  readonly onOpenHouse: (houseId: NodeId) => void;
  readonly onGoUp: () => void;
  readonly selectedHouseId: NodeId | null;
}

interface ViewTransform {
  readonly k: number;
  readonly x: number;
  readonly y: number;
}

const IDENTITY: ViewTransform = { k: 1, x: 0, y: 0 };
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 3;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

function zoomAround(view: ViewTransform, factor: number, px: number, py: number): ViewTransform {
  const k = clampZoom(view.k * factor);
  const ratio = k / view.k;
  return { k, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio };
}

const CENTER_ICON = { country: MapIcon, region: MapPin, neighborhood: Building2 } as const;

export function GraphCanvas({ snapshot, focus, mode, onDrill, onOpenHouse, onGoUp, selectedHouseId }: GraphCanvasProps) {
  const { t } = useT();
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<ViewTransform>(IDENTITY);
  const [hovered, setHovered] = useState<NodeId | null>(null);
  const dragRef = useRef<{ pointerId: number; lastX: number; lastY: number } | null>(null);

  const children = useMemo(
    () => focus.childIds.map((id) => snapshot.nodes[id]).filter((node): node is GridNode => node !== undefined),
    [focus, snapshot],
  );
  const layout: GraphLayout = useMemo(() => computeLayout(focus, children, mode), [focus, children, mode]);
  const positions = useMemo(() => new Map(layout.children.map((p) => [p.id, p])), [layout]);

  const toViewBox = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (rect === undefined || rect.width === 0) return { x: layout.width / 2, y: layout.height / 2 };
    return { x: ((clientX - rect.left) / rect.width) * layout.width, y: ((clientY - rect.top) / rect.height) * layout.height };
  };

  // Wheel zoom needs a non-passive native listener to prevent page scroll.
  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) return undefined;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && mode === 'stacked') return;
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const px = ((event.clientX - rect.left) / rect.width) * layout.width;
      const py = ((event.clientY - rect.top) / rect.height) * layout.height;
      setView((current) => zoomAround(current, Math.exp(-event.deltaY * 0.0015), px, py));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [layout.width, layout.height, mode]);

  const onBackgroundPointerDown = (event: ReactPointerEvent<SVGRectElement>) => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = toViewBox(event.clientX, event.clientY);
    dragRef.current = { pointerId: event.pointerId, lastX: point.x, lastY: point.y };
  };
  const onBackgroundPointerMove = (event: ReactPointerEvent<SVGRectElement>) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    const point = toViewBox(event.clientX, event.clientY);
    const dx = point.x - drag.lastX;
    const dy = point.y - drag.lastY;
    dragRef.current = { ...drag, lastX: point.x, lastY: point.y };
    setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
  };
  const endDrag = () => {
    dragRef.current = null;
  };

  const zoomBy = (factor: number) => setView((current) => zoomAround(current, factor, layout.width / 2, layout.height / 2));

  const activate = (node: GridNode) => {
    if (node.level === 'house') onOpenHouse(node.id);
    else onDrill(node.id);
  };

  const onNodeKey = (event: KeyboardEvent<SVGGElement>, action: () => void) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      action();
    }
  };

  const describe = (node: GridNode): string => {
    const state = t(`nodeState.${node.state}`);
    if (node.level === 'house') return t('grid.nodeAriaHouse', { name: node.name, state });
    return t('grid.nodeAriaArea', { name: node.name, state, count: node.houseCount });
  };

  const hoveredNode = hovered === null ? undefined : snapshot.nodes[hovered];
  const hoveredPos = hovered === null ? undefined : positions.get(hovered);
  const CenterIcon = CENTER_ICON[focus.level];
  const centerName = focus.level === 'country' ? t('grid.countryName') : focus.name;
  const canGoUp = focus.parentId !== null;

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${layout.width.toString()} ${layout.height.toString()}`}
        className="block h-auto w-full select-none"
        role="group"
        aria-label={t('grid.canvasAria', { name: centerName })}
        onKeyDown={(event) => {
          if ((event.key === 'Escape' || event.key === 'Backspace') && canGoUp) {
            event.preventDefault();
            onGoUp();
          }
        }}
      >
        <rect
          x={0}
          y={0}
          width={layout.width}
          height={layout.height}
          fill="transparent"
          className={cn(mode === 'radial' && 'cursor-grab active:cursor-grabbing')}
          onPointerDown={onBackgroundPointerDown}
          onPointerMove={onBackgroundPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
        <g transform={`translate(${view.x.toFixed(2)} ${view.y.toFixed(2)}) scale(${view.k.toFixed(3)})`}>
          <g key={`${focus.id}:${mode}`} className="animate-graph-in" style={{ transformOrigin: `${layout.center.x.toString()}px ${layout.center.y.toString()}px` }}>
            {layout.children.map((position) => {
              const node = snapshot.nodes[position.id];
              if (node === undefined) return null;
              return (
                <path
                  key={`edge-${position.id}`}
                  d={edgePath(layout, position)}
                  fill="none"
                  className="stroke-line-strong"
                  strokeWidth={2}
                  strokeDasharray={node.state === 'under_investigation' ? '6 6' : undefined}
                  strokeLinecap="round"
                />
              );
            })}

            <g
              role="button"
              tabIndex={canGoUp ? 0 : -1}
              aria-label={canGoUp ? t('grid.goUpAria', { name: centerName }) : centerName}
              aria-disabled={!canGoUp}
              className={cn('svg-focus-ring', canGoUp && 'cursor-pointer')}
              onClick={() => canGoUp && onGoUp()}
              onKeyDown={(event) => onNodeKey(event, () => canGoUp && onGoUp())}
            >
              <circle className="svg-focus-target" cx={layout.center.x} cy={layout.center.y} r={layout.center.r + 10} fill="transparent" stroke="transparent" />
              <circle cx={layout.center.x} cy={layout.center.y} r={layout.center.r} className="fill-primary-soft stroke-primary" strokeWidth={3} />
              <g transform={`translate(${(layout.center.x - 15).toString()} ${(layout.center.y - 15).toString()})`} className="text-primary">
                <CenterIcon size={30} aria-hidden="true" />
              </g>
              <text x={layout.center.x} y={layout.center.labelY} textAnchor="middle" className="svg-text-halo fill-ink text-[17px] font-semibold">
                {centerName}
              </text>
              <text x={layout.center.x} y={layout.center.labelY + 20} textAnchor="middle" className="svg-text-halo fill-ink-muted text-[13px]">
                {canGoUp ? t('grid.homesCountUp', { count: focus.houseCount }) : t('grid.homesCount', { count: focus.houseCount })}
              </text>
            </g>

            {layout.children.map((position) => {
              const node = snapshot.nodes[position.id];
              if (node === undefined) return null;
              return node.level === 'house' ? (
                <HouseGlyph
                  key={node.id}
                  node={node}
                  position={position}
                  selected={node.id === selectedHouseId}
                  label={describe(node)}
                  stateLabel={t(`nodeState.${node.state}`)}
                  onActivate={() => activate(node)}
                  onKey={(event) => onNodeKey(event, () => activate(node))}
                  onHover={(on) => setHovered(on ? node.id : null)}
                  hoverEnabled={mode === 'radial'}
                />
              ) : (
                <AreaGlyph
                  key={node.id}
                  node={node}
                  position={position}
                  label={describe(node)}
                  countLabel={t('grid.homesCount', { count: node.houseCount })}
                  onActivate={() => activate(node)}
                  onKey={(event) => onNodeKey(event, () => activate(node))}
                  onHover={(on) => setHovered(on ? node.id : null)}
                  hoverEnabled={mode === 'radial'}
                />
              );
            })}
          </g>
        </g>
      </svg>

      <div
        className={cn(
          'flex gap-1 rounded-xl border border-line bg-surface/90 p-1 shadow-card backdrop-blur',
          mode === 'radial' ? 'absolute right-2 top-2 flex-col' : 'ml-auto mt-2 w-fit',
        )}
      >
        <IconButton label={t('grid.zoomIn')} icon={Plus} onClick={() => zoomBy(1.25)} disabled={view.k >= MAX_ZOOM} />
        <IconButton label={t('grid.zoomOut')} icon={Minus} onClick={() => zoomBy(0.8)} disabled={view.k <= MIN_ZOOM} />
        <IconButton label={t('grid.resetView')} icon={Maximize2} onClick={() => setView(IDENTITY)} />
      </div>

      {hoveredNode !== undefined && hoveredPos !== undefined && mode === 'radial' && (
        <NodeHoverCard
          node={hoveredNode}
          leftPct={((hoveredPos.x * view.k + view.x) / layout.width) * 100}
          topPct={(((hoveredPos.y - hoveredPos.r) * view.k + view.y) / layout.height) * 100}
        />
      )}
    </div>
  );
}

interface GlyphProps<N extends GridNode> {
  readonly node: N;
  readonly position: PositionedNode;
  readonly label: string;
  readonly onActivate: () => void;
  readonly onKey: (event: KeyboardEvent<SVGGElement>) => void;
  readonly onHover: (on: boolean) => void;
  readonly hoverEnabled: boolean;
}

function hoverHandlers(onHover: (on: boolean) => void, enabled: boolean) {
  return {
    onPointerEnter: (event: ReactPointerEvent<SVGGElement>) => {
      if (enabled && event.pointerType === 'mouse') onHover(true);
    },
    onPointerLeave: () => onHover(false),
    onFocus: () => enabled && onHover(true),
    onBlur: () => onHover(false),
  };
}

function HouseGlyph({
  node,
  position,
  label,
  stateLabel,
  selected,
  onActivate,
  onKey,
  onHover,
  hoverEnabled,
}: GlyphProps<HouseNode> & { readonly stateLabel: string; readonly selected: boolean }) {
  const { x, y, r, labelY } = position;
  const Icon = NODE_STATE_SPEC[node.state].icon;
  const iconSize = Math.round(r * 0.9);
  return (
    <g
      data-tone={node.state}
      role="button"
      tabIndex={0}
      aria-label={label}
      className="svg-focus-ring cursor-pointer"
      onClick={onActivate}
      onKeyDown={onKey}
      {...hoverHandlers(onHover, hoverEnabled)}
    >
      <circle className="svg-focus-target" cx={x} cy={y} r={r + 9} fill="transparent" stroke={selected ? 'var(--focus)' : 'transparent'} strokeWidth={3} />
      {node.state === 'ai_anomaly' && <circle className="tone-pulse" cx={x} cy={y} r={r} />}
      <circle className="tone-svg transition-transform" cx={x} cy={y} r={r} strokeWidth={2.5} />
      <g transform={`translate(${(x - iconSize / 2).toString()} ${(y - iconSize / 2).toString()})`} className="tone-svg-icon">
        <Icon size={iconSize} strokeWidth={2.25} aria-hidden="true" />
      </g>
      <text x={x} y={labelY} textAnchor="middle" className="svg-text-halo fill-ink text-[15px] font-semibold">
        {node.name}
      </text>
      <text x={x} y={labelY + 18} textAnchor="middle" className="svg-text-halo fill-ink-muted text-[12.5px]">
        {stateLabel}
      </text>
    </g>
  );
}

function AreaGlyph({ node, position, label, countLabel, onActivate, onKey, onHover, hoverEnabled }: GlyphProps<AreaNode> & { readonly countLabel: string }) {
  const { x, y, r, labelY } = position;
  const Icon = NODE_STATE_SPEC[node.state].icon;
  const iconSize = Math.round(r * 0.6);
  const total = Math.max(1, node.houseCount);
  let offset = 0;
  const segments = NODE_STATES.filter((state) => node.stateCounts[state] > 0).map((state) => {
    const length = (node.stateCounts[state] / total) * 100;
    const segment = { state, length, offset };
    offset += length;
    return segment;
  });
  return (
    <g
      data-tone={node.state}
      role="button"
      tabIndex={0}
      aria-label={label}
      className="svg-focus-ring cursor-pointer"
      onClick={onActivate}
      onKeyDown={onKey}
      {...hoverHandlers(onHover, hoverEnabled)}
    >
      <circle className="svg-focus-target" cx={x} cy={y} r={r + 16} fill="transparent" stroke="transparent" strokeWidth={3} />
      {node.state === 'ai_anomaly' && <circle className="tone-pulse" cx={x} cy={y} r={r} />}
      {segments.map((segment) => (
        <circle
          key={segment.state}
          data-tone={segment.state}
          className="tone-arc"
          cx={x}
          cy={y}
          r={r + 8}
          strokeWidth={7}
          pathLength={100}
          strokeDasharray={`${Math.max(0, segment.length - 0.8).toFixed(2)} ${(100 - segment.length + 0.8).toFixed(2)}`}
          strokeDashoffset={(-segment.offset).toFixed(2)}
          transform={`rotate(-90 ${x.toString()} ${y.toString()})`}
        />
      ))}
      <circle cx={x} cy={y} r={r} className="fill-surface" stroke="var(--tone-fill)" strokeWidth={3} />
      <g transform={`translate(${(x - iconSize / 2).toString()} ${(y - iconSize / 2).toString()})`} className="tone-text">
        <Icon size={iconSize} strokeWidth={2.25} aria-hidden="true" />
      </g>
      <text x={x} y={labelY} textAnchor="middle" className="svg-text-halo fill-ink text-[16px] font-semibold">
        {node.name}
      </text>
      <text x={x} y={labelY + 19} textAnchor="middle" className="svg-text-halo fill-ink-muted text-[12.5px]">
        {countLabel}
      </text>
    </g>
  );
}
