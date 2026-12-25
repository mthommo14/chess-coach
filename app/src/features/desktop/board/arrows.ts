// The shape of an arrow on a board of 8 by 8 units. Pure.
import type { Color } from '@/api/types';
import { squareToCell } from '@/features/board/geometry';

export interface ArrowShape {
  /** The line up to the head, for an arrow with a filled one. */
  readonly shaft: string;
  readonly head: string;
  /** Where it starts, for one that grows. */
  readonly tail: { readonly x: number; readonly y: number };
  /** The line right up to the tip and the two strokes there, for an arrow with an open head. */
  readonly line: string;
  readonly barbs: string;
}

/** How far from the centre of the first square it starts, clear of the piece there, and how far before the centre of the last it ends. */
const START = 0.44;
const END = 0.1;
/** How long the head is, and half of how wide. */
const HEAD = 0.31;
const HALF = 0.17;

interface Point {
  readonly x: number;
  readonly y: number;
}

const n = (value: number) => String(Math.round(value * 1000) / 1000);
const path = (points: readonly Point[]) => points.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${n(x)} ${n(y)}`).join('');
const along = ({ x, y }: Point, by: Point, far: number): Point => ({ x: x + by.x * far, y: y + by.y * far });

function centre(square: string, orientation: Color): Point {
  const { col, row } = squareToCell(square, orientation);
  return { x: col + 0.5, y: row + 0.5 };
}

function way(a: Point, b: Point): Point {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

/** An arrow from square to square. A knight's goes round the corner, along the long side first, as the piece does. */
export function arrowShape(from: string, to: string, orientation: Color): ArrowShape | null {
  if (from === to) return null;
  const start = centre(from, orientation);
  const end = centre(to, orientation);
  const wide = Math.abs(end.x - start.x);
  const high = Math.abs(end.y - start.y);
  const bend = wide * high === 2 ? (wide > high ? { x: end.x, y: start.y } : { x: start.x, y: end.y }) : null;
  const last = way(bend ?? start, end);
  const side: Point = { x: -last.y, y: last.x };
  const tip = along(end, last, -END);
  const neck = along(tip, last, -HEAD);
  const points = [along(start, way(start, bend ?? end), START), ...(bend ? [bend] : [])];
  const corners = [along(neck, side, HALF), along(neck, side, -HALF)] as const;
  return {
    shaft: path([...points, neck]),
    head: `${path([tip, ...corners])}Z`,
    tail: points[0]!,
    line: path([...points, tip]),
    barbs: path([corners[0], tip, corners[1]]),
  };
}

/** How far a cross goes from the middle of its square. */
const CROSS = 0.3;

/** The two lines over a square whose piece is to go. */
export function crossShape(square: string, orientation: Color): string {
  const { x, y } = centre(square, orientation);
  const [left, right, top, bottom] = [x - CROSS, x + CROSS, y - CROSS, y + CROSS];
  return path([{ x: left, y: top }, { x: right, y: bottom }]) + path([{ x: right, y: top }, { x: left, y: bottom }]);
}
