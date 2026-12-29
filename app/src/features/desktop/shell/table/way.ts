// The way from where a thing is seen to where it belongs, in numbers. Pure.
import type { Place, Rect } from '../../geometry';

/** How far from its place a thing is drawn, and how many times as large. */
export interface Way {
  readonly x: number;
  readonly y: number;
  readonly s: number;
  /** How many pixels higher a sheet is that becomes lower on its way, and below zero the other way round. */
  readonly tall?: number;
  /** How many times as wide and as high the ground of a sheet is drawn that lies another way afterwards. */
  readonly ground?: { readonly w: number; readonly h: number };
}

export const HOME: Way = { x: 0, y: 0, s: 1 };

/** The nearer of the two ends of a thing. An edge that stays where it is does not move, whatever becomes of the other. */
const nearer = (start: number, end: number) => (Math.abs(end) < Math.abs(start) ? end : start);

/** The scoresheet at the side is high and narrow, and under two boards low and wide. No sheet changes this much that stays where it is. */
const isTurned = (was: Rect, now: Rect) => Math.abs(was.w - now.w) > 240 && Math.abs(was.y - now.y) > 100;

/**
 * From where a thing was to where it is now. A board is drawn larger or smaller on the way. A sheet has text on it, so it
 * has its new width at once, and goes there by the edge that has the shortest way, or by the upper one where that is all there
 * is to see. Its height wraps no line anew, so one that `grows` goes by its upper and its lower edge, each its own way. It
 * comes from over the edge of the window as high as it will be. Of one that lies another way afterwards only the ground goes,
 * by all four of its edges. What stands in the middle of its place, as the pill does, is seen there and not at an edge.
 */
export function wayFrom(was: Place, now: Place, scales: boolean, middle = false): Way {
  if (scales) return { x: was.x - now.x, y: was.y - now.y, s: now.w > 0 ? was.w / now.w : 1 };
  if (middle) return { x: was.x + was.w / 2 - now.x - now.w / 2, y: was.y - now.y, s: 1 };
  if (now.rises) return { x: was.x - now.x, y: was.y - now.y, s: 1 };
  // A thing without `grows`, such as the edge between two sheets, can turn like this as well, but has no ground to be drawn.
  if (now.grows && isTurned(was, now)) return { x: was.x - now.x, y: was.y - now.y, s: 1, ground: { w: was.w / now.w, h: was.h / now.h } };
  const x = nearer(was.x - now.x, was.x + was.w - now.x - now.w);
  if (now.grows && !was.away && was.h !== now.h) return { x, y: was.y - now.y, s: 1, tall: was.h - now.h };
  return { x, y: nearer(was.y - now.y, was.y + was.h - now.y - now.h), s: 1 };
}

/** What is left of a way when a share of it is done. */
export function left({ x, y, s, tall, ground }: Way, done: number): Way {
  const size = (from: number) => 1 + (from - 1) * (1 - done);
  return { x: x * (1 - done), y: y * (1 - done), s: size(s), ...(tall === undefined ? {} : { tall: tall * (1 - done) }), ...(ground ? { ground: { w: size(ground.w), h: size(ground.h) } } : {}) };
}

/** Where a thing is seen that is still on its way to a place. */
export function seenAt({ x, y, w, h }: Rect, way: Way, scales: boolean): Rect {
  const size = way.ground ?? { w: scales ? way.s : 1, h: scales ? way.s : 1 };
  return { x: x + way.x, y: y + way.y, w: w * size.w, h: h * size.h + (way.tall ?? 0) };
}

/** Too little to be seen. */
export const isHome = ({ x, y, s, tall = 0, ground }: Way): boolean => [x, y, tall].every((far) => Math.abs(far) < 0.5) && [s, ground?.w ?? 1, ground?.h ?? 1].every((size) => Math.abs(size - 1) < 0.002);

export const isSame = (a: Rect, b: Rect): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** Always both, so that the browser goes from one to the other step by step, as `left` does. */
export const drawn = ({ x, y, s }: Way): string => `translate(${x}px, ${y}px) scale(${s})`;

/** The ground of a sheet that lies in its place already. */
export const groundOf = ({ x, y, ground }: Way): string => `translate(${x}px, ${y}px) scale(${ground?.w ?? 1}, ${ground?.h ?? 1})`;
