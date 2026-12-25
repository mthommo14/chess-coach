// What a line drawn by hand means: an arrow, a loop round some squares, or a cross on one. A shape that nobody could read is
// nothing. Pure. A point is in squares from the top left corner of the board as it lies on the screen.
import type { Color } from '@/api/types';
import { cellToSquare } from '@/features/board/geometry';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** One line, from where the pen came down to where it was lifted. */
export interface Ink {
  readonly points: readonly Point[];
  /** When it began and ended, in milliseconds. */
  readonly began: number;
  readonly ended: number;
}

export type Shape =
  | { readonly kind: 'arrow'; readonly from: string; readonly to: string; readonly tip: Point }
  | { readonly kind: 'loop'; readonly squares: readonly string[] }
  /** Of two lines, when `before` is part of it and means nothing by itself, or of one. */
  | { readonly kind: 'cross'; readonly square: string; readonly before: boolean }
  /** Perhaps the first half of a cross. */
  | { readonly kind: 'half' }
  /** Belongs to the point of the arrow before, for somebody who draws all of it. */
  | { readonly kind: 'point'; readonly tip: Point };

/** The line before, and what it was. */
export interface Before {
  readonly ink: Ink;
  readonly shape: Shape | null;
}

/** So long after the first half of a cross the second still belongs to it. */
export const HALF_WAITS = 1300;

/** A line closer than this to the one before it tells no more than that the hand shook. */
const STEP = 0.12;
/** Anything smaller is a dot. */
const LEAST = 0.35;
/** An arrow is at least so long. Between the middles of two squares it is 1. */
const SHORT = 0.45;
/** A line of a cross is no longer than this: from corner to corner of a square is 1.4. */
const LONG = 1.8;
/** So far beside a square a line still means it, when that makes a move of it. */
const BESIDE = 0.24;
/** No line of the point of an arrow goes further from its tip than this. */
const POINT = 0.75;
/** So far beyond the edge of the board it is taken away from it. */
const OFF = 0.4;

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const inCell = ({ x, y }: Point) => ({ col: Math.min(7, Math.max(0, Math.floor(x))), row: Math.min(7, Math.max(0, Math.floor(y))) });
/** How far a point is from the middle of its square, to the side and up or down. */
const offMiddle = (point: Point) => {
  const { col, row } = inCell(point);
  return { x: Math.abs(point.x - col - 0.5), y: Math.abs(point.y - row - 0.5) };
};

const isMiddle = (point: Point) => Math.max(offMiddle(point).x, offMiddle(point).y) < 0.3;

/** The line without what the hand shook, and with both of its ends. */
function steady(points: readonly Point[]): readonly Point[] {
  const out: Point[] = [];
  for (const point of points) if (out.length === 0 || gap(out.at(-1)!, point) >= STEP) out.push(point);
  const end = points.at(-1);
  if (end && out.at(-1) !== end) out.push(end);
  return out;
}

const lengthOf = (points: readonly Point[]) => points.reduce((sum, point, index) => (index === 0 ? 0 : sum + gap(points[index - 1]!, point)), 0);

function boxOf(points: readonly Point[]) {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

/** How far the line goes away from the straight way between two points. */
function strays(points: readonly Point[], a: Point, b: Point): number {
  const long = gap(a, b);
  return Math.max(0, ...points.map(({ x, y }) => Math.abs((b.x - a.x) * (a.y - y) - (a.x - x) * (b.y - a.y)) / long));
}

/** The closed part of a line whose end came back to its beginning, and what goes on past that at both ends, or null. */
function closed(points: readonly Point[]): { readonly loop: readonly Point[]; readonly tails: readonly [number, number] } | null {
  const { left, right, top, bottom } = boxOf(points);
  if (Math.min(right - left, bottom - top) < LEAST) return null;
  const part = Math.floor(points.length / 3);
  let best = { gap: Infinity, from: 0, to: 0 };
  for (let from = 0; from < part; from++) {
    for (let to = points.length - part; to < points.length; to++) {
      const far = gap(points[from]!, points[to]!);
      if (far < best.gap) best = { gap: far, from, to };
    }
  }
  const long = Math.hypot(right - left, bottom - top);
  if (best.gap > 0.25 + 0.15 * long) return null;
  const loop = points.slice(best.from, best.to + 1);
  const area = Math.abs(loop.reduce((sum, { x, y }, index) => sum + x * loop[(index + 1) % loop.length]!.y - loop[(index + 1) % loop.length]!.x * y, 0)) / 2;
  // There and back along the same way has nothing in it.
  const box = boxOf(loop);
  if (area < 0.3 * (box.right - box.left) * (box.bottom - box.top)) return null;
  return { loop, tails: [lengthOf(points.slice(0, best.from + 1)), lengthOf(points.slice(best.to))] };
}

function inside(loop: readonly Point[], { x, y }: Point): boolean {
  let winds = 0;
  loop.forEach((a, index) => {
    const b = loop[(index + 1) % loop.length]!;
    if (a.y <= y === b.y <= y) return;
    if (a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x) > x) winds += b.y > a.y ? 1 : -1;
  });
  return winds !== 0;
}

/** The squares that a loop goes round: those that are half in it, or, for one that is drawn tight, those most in it. */
function ringed(loop: readonly Point[], orientation: Color): readonly string[] {
  const FINE = 8;
  const shares = Array.from({ length: 64 }, (_, index) => {
    const [col, row] = [index % 8, Math.floor(index / 8)];
    let within = 0;
    for (let i = 0; i < FINE * FINE; i++) if (inside(loop, { x: col + ((i % FINE) + 0.5) / FINE, y: row + (Math.floor(i / FINE) + 0.5) / FINE })) within++;
    return { square: cellToSquare(col, row, orientation)!, share: within / (FINE * FINE) };
  });
  const most = Math.max(...shares.map(({ share }) => share));
  if (most === 0) return [];
  // One that is smaller than a square is about one square.
  const least = most < 0.3 ? most : Math.min(0.5, 0.6 * most);
  const squares = shares.filter(({ share }) => share >= least).map(({ square }) => square);
  return most < 0.3 ? squares.slice(0, 1) : squares;
}

/** Whether a line is one of the two of a cross on a square: short, straight, and over the middle of it. */
function isHalf(points: readonly Point[]): boolean {
  const [a, b] = [points[0]!, points.at(-1)!];
  const long = gap(a, b);
  if (long < LEAST || long > LONG || strays(points, a, b) > 0.25 * long) return false;
  // From the middle of one square to the middle of the next it is an arrow.
  if ((Math.floor(a.x) !== Math.floor(b.x) || Math.floor(a.y) !== Math.floor(b.y)) && isMiddle(a) && isMiddle(b)) return false;
  const off = offMiddle(middle(a, b));
  const slope = Math.abs(b.x - a.x) / long;
  return Math.max(off.x, off.y) < 0.27 && slope > 0.3 && slope < 0.87;
}

/** The square of the cross that two lines make, or null. */
function crossOf(first: readonly Point[], second: readonly Point[], orientation: Color): string | null {
  const [a, b, c, d] = [first[0]!, first.at(-1)!, second[0]!, second.at(-1)!];
  const longs = [gap(a, b), gap(c, d)] as const;
  if (Math.min(...longs) < LEAST || Math.max(...longs) > LONG || Math.max(...longs) > 3 * Math.min(...longs)) return null;
  if (strays(first, a, b) > 0.3 * longs[0] || strays(second, c, d) > 0.3 * longs[1]) return null;
  const turn = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  // The two go nearly the same way.
  if (Math.abs(turn) < 0.5 * longs[0] * longs[1]) return null;
  const along = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / turn;
  const across = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / turn;
  if (Math.min(along, across) < 0.1 || Math.max(along, across) > 0.9) return null;
  const at = { x: a.x + along * (b.x - a.x), y: a.y + along * (b.y - a.y) };
  const off = offMiddle(at);
  // Two short arrows that cross do it on the corner of four squares.
  if (Math.min(off.x, off.y) > 0.3) return null;
  const { col, row } = inCell(at);
  return cellToSquare(col, row, orientation);
}

/** The squares that a point can mean: its own, then those that it is only just beside. */
function near(point: Point): readonly { readonly col: number; readonly row: number }[] {
  const { col, row } = inCell(point);
  const outside = (value: number, from: number) => Math.max(0, from - value, value - from - 1);
  const all: { readonly col: number; readonly row: number; readonly far: number }[] = [];
  for (let c = Math.max(0, col - 1); c <= Math.min(7, col + 1); c++) {
    for (let r = Math.max(0, row - 1); r <= Math.min(7, row + 1); r++) all.push({ col: c, row: r, far: Math.hypot(outside(point.x, c), outside(point.y, r)) });
  }
  return all.filter(({ far }) => far <= BESIDE).sort((a, b) => a.far - b.far);
}

/** Where a line goes from and where to. Its tip is the point furthest from its beginning: some draw the point of the arrow in the same go. */
function arrowOf(points: readonly Point[], orientation: Color, goes: (from: string, to: string) => boolean): Shape | null {
  const start = points[0]!;
  const last = points.reduce((far, point, index) => (gap(start, point) > gap(start, points[far]!) ? index : far), 0);
  const tip = points[last]!;
  const long = gap(start, tip);
  if (long < SHORT || Math.min(tip.x, tip.y) < -OFF || Math.max(tip.x, tip.y) > 8 + OFF) return null;
  const shaft = points.slice(0, last + 1);
  const rest = points.slice(last);
  // A knight's goes round the corner.
  if (strays(shaft, start, tip) > Math.max(1, 0.32 * long) || lengthOf(shaft) > 1.9 * long) return null;
  if (rest.some((point) => gap(tip, point) > Math.min(1.1, 0.6 * long)) || lengthOf(rest) > 3) return null;
  const name = ({ col, row }: { readonly col: number; readonly row: number }) => cellToSquare(col, row, orientation)!;
  const [froms, tos] = [near(start).map(name), near(tip).map(name)];
  for (const from of froms) for (const to of tos) if (from !== to && goes(from, to)) return { kind: 'arrow', from, to, tip };
  return froms[0] === tos[0] ? null : { kind: 'arrow', from: froms[0]!, to: tos[0]!, tip };
}

/** What a line means after the one before it. `goes` says whether a piece could go so: a line that ends just beside a square means the one that makes sense. */
export function readInk(ink: Ink, before: Before | null, orientation: Color, goes: (from: string, to: string) => boolean = () => false): Shape | null {
  const points = steady(ink.points);
  if (points.length < 2) return null;
  if (before && ink.began - before.ink.ended < HALF_WAITS) {
    const square = crossOf(steady(before.ink.points), points, orientation);
    if (square) return { kind: 'cross', square, before: true };
    const { shape } = before;
    if ((shape?.kind === 'arrow' || shape?.kind === 'point') && points.every((point) => gap(point, shape.tip) < POINT)) return { kind: 'point', tip: shape.tip };
  }
  const round = closed(points);
  if (round) {
    // A cross in one go: it comes back over itself in the middle, and as much of it lies on the far side.
    if (Math.min(...round.tails) > 0.17 * lengthOf(points) && lengthOf(points) < 5) {
      const { col, row } = inCell(round.loop[0]!);
      return { kind: 'cross', square: cellToSquare(col, row, orientation)!, before: false };
    }
    const squares = ringed(round.loop, orientation);
    return squares.length > 0 ? { kind: 'loop', squares } : null;
  }
  return isHalf(points) ? { kind: 'half' } : arrowOf(points, orientation, goes);
}
