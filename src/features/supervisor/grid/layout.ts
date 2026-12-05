/**
 * Deterministic, overlap-free layouts for the focused level of the grid.
 * - radial  (desktop): focused area in the centre, children on a ring.
 * - stacked (mobile):  focused area on top, children in a 2-column grid sized
 *   so every node stays a ≥44px touch target at typical phone widths.
 */
import type { GridNode, NodeId } from '@/types';

export type LayoutMode = 'radial' | 'stacked';

export interface PositionedNode {
  readonly id: NodeId;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Y of the first label line (below the node). */
  readonly labelY: number;
}

export interface GraphLayout {
  readonly mode: LayoutMode;
  readonly width: number;
  readonly height: number;
  readonly center: PositionedNode;
  readonly children: readonly PositionedNode[];
}

const RADIAL = { width: 1000, height: 720, cx: 500, cy: 350, ring: 235, centerR: 62, areaR: 54, houseR: 38 } as const;
const STACKED = { width: 360, cx: 180, centerY: 58, centerR: 40, firstRowY: 214, rowGap: 152, columns: [92, 268], areaR: 36, houseR: 32 } as const;

export function computeLayout(focus: GridNode, children: readonly GridNode[], mode: LayoutMode): GraphLayout {
  if (mode === 'radial') {
    const count = children.length;
    const start = count === 2 ? Math.PI : -Math.PI / 2;
    const positioned = children.map((child, index): PositionedNode => {
      const angle = start + (2 * Math.PI * index) / Math.max(1, count);
      const r = child.level === 'house' ? RADIAL.houseR : RADIAL.areaR;
      const x = RADIAL.cx + RADIAL.ring * Math.cos(angle);
      const y = RADIAL.cy + RADIAL.ring * Math.sin(angle);
      // Labels sit on the side away from the centre so edges never cross them.
      const above = y < RADIAL.cy - 1;
      const labelY = above ? y - r - (child.level === 'house' ? 30 : 38) : y + r + (child.level === 'house' ? 22 : 30);
      return { id: child.id, x: round(x), y: round(y), r, labelY: round(labelY) };
    });
    return {
      mode,
      width: RADIAL.width,
      height: RADIAL.height,
      center: { id: focus.id, x: RADIAL.cx, y: RADIAL.cy, r: RADIAL.centerR, labelY: RADIAL.cy + RADIAL.centerR + 26 },
      children: positioned,
    };
  }

  const positioned = children.map((child, index): PositionedNode => {
    const column = STACKED.columns[index % 2] ?? STACKED.cx;
    const row = Math.floor(index / 2);
    const single = children.length === 1;
    const r = child.level === 'house' ? STACKED.houseR : STACKED.areaR;
    const y = STACKED.firstRowY + row * STACKED.rowGap;
    return { id: child.id, x: single ? STACKED.cx : column, y, r, labelY: y + r + 22 };
  });
  const rows = Math.max(1, Math.ceil(children.length / 2));
  return {
    mode,
    width: STACKED.width,
    height: STACKED.firstRowY + (rows - 1) * STACKED.rowGap + 90,
    center: { id: focus.id, x: STACKED.cx, y: STACKED.centerY, r: STACKED.centerR, labelY: STACKED.centerY + STACKED.centerR + 22 },
    children: positioned,
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Path for the edge from the focused node to a child (straight or gently curved). */
export function edgePath(layout: GraphLayout, child: PositionedNode): string {
  const { center } = layout;
  const dx = child.x - center.x;
  const dy = child.y - center.y;
  const distance = Math.hypot(dx, dy) || 1;
  const sx = center.x + (dx / distance) * center.r;
  const sy = center.y + (dy / distance) * center.r;
  const ex = child.x - (dx / distance) * (child.r + 8);
  const ey = child.y - (dy / distance) * (child.r + 8);
  if (layout.mode === 'radial') return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;
  // Stacked: a vertical spine between the two columns, then a horizontal branch,
  // so edges never pass through nodes of earlier rows.
  const top = (center.y + center.r).toFixed(1);
  if (Math.abs(child.x - center.x) < 1) return `M ${center.x.toFixed(1)} ${top} L ${center.x.toFixed(1)} ${(child.y - child.r - 8).toFixed(1)}`;
  const branchEnd = child.x < center.x ? child.x + child.r + 8 : child.x - child.r - 8;
  return `M ${center.x.toFixed(1)} ${top} L ${center.x.toFixed(1)} ${child.y.toFixed(1)} L ${branchEnd.toFixed(1)} ${child.y.toFixed(1)}`;
}

/** Lists pairs of nodes whose circles or labels overlap (used by layout tests). */
export function findOverlaps(layout: GraphLayout, labelWidth: number, labelHeight: number): string[] {
  const boxes = [layout.center, ...layout.children].map((node) => ({
    id: node.id,
    left: Math.min(node.x - node.r - 8, node.x - labelWidth / 2),
    right: Math.max(node.x + node.r + 8, node.x + labelWidth / 2),
    top: Math.min(node.y - node.r - 8, node.labelY - 16),
    bottom: Math.max(node.y + node.r + 8, node.labelY + labelHeight),
  }));
  const problems: string[] = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      if (a === undefined || b === undefined) continue;
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) problems.push(`${a.id}×${b.id}`);
    }
  }
  return problems;
}
