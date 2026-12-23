// The shape of an arrow on a board of 8 by 8 units, from docs/desktop-ux.md. Pure.
import type { Color } from '@/api/types';
import { squareToCell } from '@/features/board/geometry';

export interface ArrowShape {
  /** The line, drawn with a round stroke of ARROW_WIDTH. */
  readonly shaft: string;
  readonly head: string;
}

export const ARROW_WIDTH = 0.17;
const SHORT_OF_CENTRE = 0.12;

const n = (value: number) => String(Math.round(value * 1000) / 1000);

export function arrowShape(from: string, to: string, orientation: Color): ArrowShape | null {
  const a = squareToCell(from, orientation);
  const b = squareToCell(to, orientation);
  const start = { x: a.col + 0.5, y: a.row + 0.5 };
  const end = { x: b.col + 0.5, y: b.row + 0.5 };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (dx === 0 && dy === 0) return null;
  const knight = (Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1);
  if (!knight) {
    const length = Math.hypot(dx, dy);
    // One square is too short for a gap at the start as well as a full head.
    const [gap, head] = length < 1.5 ? [0.1, 0.36] : [0.3, 0.42];
    return shape([{ x: start.x + (dx / length) * gap, y: start.y + (dy / length) * gap }], end, dx / length, dy / length, head);
  }
  // A knight goes along the longer side first, then turns.
  const corner = Math.abs(dx) > Math.abs(dy) ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
  const out = { x: Math.sign(corner.x - start.x), y: Math.sign(corner.y - start.y) };
  const turn = { x: Math.sign(end.x - corner.x), y: Math.sign(end.y - corner.y) };
  return shape([{ x: start.x + out.x * 0.45, y: start.y + out.y * 0.45 }, corner], end, turn.x, turn.y, 0.42);
}

function shape(points: { x: number; y: number }[], end: { x: number; y: number }, ux: number, uy: number, head: number): ArrowShape {
  const tip = { x: end.x - ux * SHORT_OF_CENTRE, y: end.y - uy * SHORT_OF_CENTRE };
  const neck = { x: tip.x - ux * head, y: tip.y - uy * head };
  // The line runs a little into the head so no seam shows between them.
  const stop = { x: neck.x + ux * 0.06, y: neck.y + uy * 0.06 };
  const path = [...points, stop].map((p, i) => `${i === 0 ? 'M' : 'L'}${n(p.x)} ${n(p.y)}`).join('');
  const half = 0.27;
  return {
    shaft: path,
    head: `M${n(tip.x)} ${n(tip.y)}L${n(neck.x - uy * half)} ${n(neck.y + ux * half)}L${n(neck.x + uy * half)} ${n(neck.y - ux * half)}Z`,
  };
}
