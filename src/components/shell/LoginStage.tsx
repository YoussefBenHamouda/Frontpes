/**
 * Login visual centerpiece: an isometric stack of three plates (Home, Grid,
 * Platform), one per demo role. Pure SVG + CSS, no extra dependencies.
 *
 * - Pointer movement sets `--px` / `--py` on the stage (no React re-render);
 *   each layer translates by its own depth for a calm parallax.
 * - Layers float autonomously and energy lines flow between them.
 * - `active` highlights the layer that belongs to the hovered/focused role.
 * - All colours come from `--stage-*` / `--role-*` tokens in index.css.
 * - Reduced motion: parallax is not attached and CSS animations are stopped.
 */
import { useEffect, useRef } from 'react';
import type { Role } from '@/types';
import { useT } from '@/i18n/useT';
import type { TranslationKey } from '@/i18n/translations';

const CX = 300;
const HALF_W = 210;
const HALF_H = 121;
const THICKNESS = 12;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Plate coordinates (u, v in -1…1, z in px above the plate) → screen point. */
function iso(y0: number, u: number, v: number, z = 0): Point {
  return { x: CX + ((u - v) * HALF_W) / 2, y: y0 + ((u + v) * HALF_H) / 2 - z };
}

function pts(points: readonly Point[]): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function Plate({ y0 }: { readonly y0: number }) {
  const top = iso(y0, -1, -1);
  const right = iso(y0, 1, -1);
  const bottom = iso(y0, 1, 1);
  const left = iso(y0, -1, 1);
  const down = (p: Point): Point => ({ x: p.x, y: p.y + THICKNESS });
  return (
    <g>
      <polygon className="stage-plate-side" points={pts([left, bottom, down(bottom), down(left)])} />
      <polygon className="stage-plate-side stage-plate-side-dark" points={pts([bottom, right, down(right), down(bottom)])} />
      <polygon className="stage-plate-top" points={pts([top, right, bottom, left])} />
      {/* Inner hairline grid on the plate surface. */}
      {[-0.5, 0, 0.5].map((k) => (
        <g key={k} className="stage-plate-grid">
          <line x1={iso(y0, k, -1).x} y1={iso(y0, k, -1).y} x2={iso(y0, k, 1).x} y2={iso(y0, k, 1).y} />
          <line x1={iso(y0, -1, k).x} y1={iso(y0, -1, k).y} x2={iso(y0, 1, k).x} y2={iso(y0, 1, k).y} />
        </g>
      ))}
    </g>
  );
}

function LayerLabel({ y0, index, title, role }: { readonly y0: number; readonly index: string; readonly title: string; readonly role: string }) {
  const corner = iso(y0, 1, -1);
  return (
    <g className="stage-label">
      <line className="stage-label-rule" x1={corner.x + 6} y1={corner.y} x2={corner.x + 26} y2={corner.y} />
      <text x={corner.x + 34} y={corner.y - 4} className="stage-label-eyebrow">
        {index} · {title}
      </text>
      <text x={corner.x + 34} y={corner.y + 13} className="stage-label-role">
        {role}
      </text>
    </g>
  );
}

/* ---------------------------------------------------------------- Home layer */
const HOME_Y = 150;

function House() {
  const [u0, u1, v0, v1] = [-0.42, 0.28, -0.3, 0.3];
  const wallH = 46;
  const ridgeH = 78;
  const vm = (v0 + v1) / 2;
  const A = (z: number) => iso(HOME_Y, u0, v0, z);
  const B = (z: number) => iso(HOME_Y, u1, v0, z);
  const C = (z: number) => iso(HOME_Y, u1, v1, z);
  const D = (z: number) => iso(HOME_Y, u0, v1, z);
  const R0 = iso(HOME_Y, u0, vm, ridgeH);
  const R1 = iso(HOME_Y, u1, vm, ridgeH);
  const eaveL = D(wallH);
  const eaveR = C(wallH);

  // Solar array on the front roof plane, three panels across.
  const panel = (a: number, b: number) => {
    const s0 = 0.18;
    const s1 = 0.82;
    const p = (t: number, s: number) => lerp(lerp(eaveL, R0, s), lerp(eaveR, R1, s), t);
    return [p(a, s0), p(b, s0), p(b, s1), p(a, s1)];
  };

  // Door and window on the front-left wall (v = v1).
  const wallPoint = (t: number, z: number) => lerp(D(z), C(z), t);

  return (
    <g>
      <ellipse className="stage-shadow" cx={iso(HOME_Y, (u0 + u1) / 2, vm).x} cy={iso(HOME_Y, (u0 + u1) / 2, vm).y + 8} rx={98} ry={30} />
      <polygon className="stage-roof-back" points={pts([A(wallH), B(wallH), R1, R0])} />
      <polygon className="stage-wall" points={pts([D(0), C(0), C(wallH), D(wallH)])} />
      <polygon className="stage-wall-shade" points={pts([C(0), B(0), B(wallH), C(wallH)])} />
      <polygon className="stage-wall-shade" points={pts([B(wallH), C(wallH), R1])} />
      <polygon className="stage-wall-trim" points={pts([wallPoint(0.14, 0), wallPoint(0.3, 0), wallPoint(0.3, 30), wallPoint(0.14, 30)])} />
      <polygon className="stage-window" points={pts([wallPoint(0.46, 16), wallPoint(0.86, 16), wallPoint(0.86, 34), wallPoint(0.46, 34)])} />
      <polygon className="stage-roof" points={pts([eaveL, eaveR, R1, R0])} />
      {[
        [0.06, 0.34],
        [0.36, 0.64],
        [0.66, 0.94],
      ].map(([a = 0, b = 1]) => (
        <polygon key={a} className="stage-panel" points={pts(panel(a, b))} />
      ))}
      <line className="stage-ridge" x1={R0.x} y1={R0.y} x2={R1.x} y2={R1.y} />
    </g>
  );
}

/* ---------------------------------------------------------------- Grid layer */
const GRID_Y = 350;
const GRID_NODES: readonly (readonly [number, number])[] = [
  [0, 0],
  [-0.62, -0.38],
  [0.55, -0.55],
  [0.62, 0.38],
  [-0.4, 0.62],
  [-0.75, 0.2],
  [0.15, 0.72],
];
const GRID_EDGES: readonly (readonly [number, number])[] = [
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [1, 5],
  [4, 6],
  [3, 6],
  [2, 3],
];

function GridNetwork() {
  const node = (i: number): Point => {
    const n = GRID_NODES[i] ?? [0, 0];
    return iso(GRID_Y, n[0], n[1]);
  };
  return (
    <g>
      {GRID_EDGES.map(([a, b]) => {
        const p = node(a);
        const q = node(b);
        return (
          <g key={`${a}-${b}`}>
            <line className="stage-edge" x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
            <line className="stage-edge-flow login-flow" x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
          </g>
        );
      })}
      {GRID_NODES.map((_, i) => {
        const p = node(i);
        const hub = i === 0;
        const mast = hub ? 30 : 18;
        return (
          <g key={i}>
            <ellipse className="stage-node-base" cx={p.x} cy={p.y} rx={hub ? 15 : 8} ry={hub ? 8.5 : 4.5} />
            <line className="stage-mast" x1={p.x} y1={p.y} x2={p.x} y2={p.y - mast} />
            <circle className={hub ? 'stage-node-hub' : 'stage-node'} cx={p.x} cy={p.y - mast} r={hub ? 5 : 3.2} />
          </g>
        );
      })}
    </g>
  );
}

/* ------------------------------------------------------------ Platform layer */
const PLATFORM_Y = 550;
const BLOCKS: readonly (readonly [number, number, number])[] = [
  [-0.55, -0.55, 14],
  [-0.15, -0.55, 22],
  [0.25, -0.55, 10],
  [-0.55, -0.15, 8],
  [-0.15, -0.15, 30],
  [0.25, -0.15, 16],
  [-0.55, 0.25, 18],
  [-0.15, 0.25, 12],
  [0.25, 0.25, 24],
];

function DataBlocks() {
  const size = 0.3;
  return (
    <g>
      {BLOCKS.map(([u, v, h], i) => {
        const top = [iso(PLATFORM_Y, u, v, h), iso(PLATFORM_Y, u + size, v, h), iso(PLATFORM_Y, u + size, v + size, h), iso(PLATFORM_Y, u, v + size, h)];
        const leftFace = [iso(PLATFORM_Y, u, v + size), iso(PLATFORM_Y, u + size, v + size), iso(PLATFORM_Y, u + size, v + size, h), iso(PLATFORM_Y, u, v + size, h)];
        const rightFace = [iso(PLATFORM_Y, u + size, v + size), iso(PLATFORM_Y, u + size, v), iso(PLATFORM_Y, u + size, v, h), iso(PLATFORM_Y, u + size, v + size, h)];
        const highlight = i === 4;
        return (
          <g key={i} className={highlight ? 'stage-block stage-block-active' : 'stage-block'}>
            <polygon className="stage-block-left" points={pts(leftFace)} />
            <polygon className="stage-block-right" points={pts(rightFace)} />
            <polygon className="stage-block-top" points={pts(top)} />
          </g>
        );
      })}
    </g>
  );
}

/* --------------------------------------------------------------------- Stage */
interface LayerSpec {
  readonly role: Role;
  readonly y0: number;
  readonly depth: '1' | '2' | '3';
  readonly titleKey: TranslationKey;
  readonly index: string;
}

const LAYERS: readonly LayerSpec[] = [
  { role: 'admin', y0: PLATFORM_Y, depth: '1', titleKey: 'login.layer.platform', index: '03' },
  { role: 'supervisor', y0: GRID_Y, depth: '2', titleKey: 'login.layer.grid', index: '02' },
  { role: 'client', y0: HOME_Y, depth: '3', titleKey: 'login.layer.home', index: '01' },
];

export function LoginStage({ active }: { readonly active: Role | null }) {
  const { t } = useT();
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (stage === null) return undefined;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduce.matches) return undefined;
    let frame = 0;
    let nextX = 0;
    let nextY = 0;
    const apply = () => {
      frame = 0;
      stage.style.setProperty('--px', nextX.toFixed(3));
      stage.style.setProperty('--py', nextY.toFixed(3));
    };
    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(apply);
    };
    const onMove = (event: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      nextX = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
      nextY = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
      schedule();
    };
    const onLeave = () => {
      nextX = 0;
      nextY = 0;
      schedule();
    };
    // Listen on the window so the scene also responds while the pointer is over the role cards.
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={stageRef} className="login-stage" data-active={active ?? undefined} aria-hidden="true">
      <div className="login-stage-dots" />
      <div className="login-stage-spot" />
      <div className="login-stage-orb login-stage-orb-a" />
      <div className="login-stage-orb login-stage-orb-b" />

      <svg className="login-stage-svg" viewBox="0 0 760 720" preserveAspectRatio="xMidYMid meet" focusable="false">
        {LAYERS.map((layer) => (
          <g key={layer.role}>
            {/* Energy beam rising from this layer's centre to the one above (drawn under the upper plate). */}
            {layer.role !== 'admin' && (
              <g className="login-layer" data-depth={layer.depth}>
                <line className="stage-beam" x1={CX} y1={layer.y0 + 200} x2={CX} y2={layer.y0} />
                <line className="stage-beam-flow login-flow login-flow-slow" x1={CX} y1={layer.y0 + 200} x2={CX} y2={layer.y0} />
              </g>
            )}
            <g className="login-layer" data-depth={layer.depth} data-layer={layer.role}>
              <g className="login-float" data-depth={layer.depth}>
                <Plate y0={layer.y0} />
                {layer.role === 'client' && <House />}
                {layer.role === 'supervisor' && <GridNetwork />}
                {layer.role === 'admin' && <DataBlocks />}
                <LayerLabel y0={layer.y0} index={layer.index} title={t(layer.titleKey)} role={t(`role.${layer.role}`)} />
              </g>
            </g>
          </g>
        ))}
      </svg>

      <p className="login-stage-caption">{t('login.stageCaption')}</p>
    </div>
  );
}
