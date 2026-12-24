// The way from where a thing is seen to where it belongs, in numbers. Pure.
import type { Place, Rect } from '../../geometry';

/** How far from its place a thing is drawn, and how many times as large. */
export interface Way {
  readonly x: number;
  readonly y: number;
  readonly s: number;
}

export const HOME: Way = { x: 0, y: 0, s: 1 };

/** The nearer of the two ends of a thing. An edge that stays where it is does not move, whatever becomes of the other. */
const nearer = (start: number, end: number) => (Math.abs(end) < Math.abs(start) ? end : start);

/**
 * From where a thing was to where it is now. A board is drawn larger or smaller on the way. A sheet has text on it, so it
 * has its new size at once, and goes there by the edge that has the shortest way, or by the upper one where that is all there
 * is to see. What stands in the middle of its place, as the pill does, is seen there and not at an edge.
 */
export function wayFrom(was: Rect, now: Place, scales: boolean, middle = false): Way {
  if (scales) return { x: was.x - now.x, y: was.y - now.y, s: now.w > 0 ? was.w / now.w : 1 };
  if (middle) return { x: was.x + was.w / 2 - now.x - now.w / 2, y: was.y - now.y, s: 1 };
  if (now.rises) return { x: was.x - now.x, y: was.y - now.y, s: 1 };
  return { x: nearer(was.x - now.x, was.x + was.w - now.x - now.w), y: nearer(was.y - now.y, was.y + was.h - now.y - now.h), s: 1 };
}

/** What is left of a way when a share of it is done. */
export const left = ({ x, y, s }: Way, done: number): Way => ({ x: x * (1 - done), y: y * (1 - done), s: 1 + (s - 1) * (1 - done) });

/** Where a thing is seen that is still on its way to a place. */
export const seenAt = ({ x, y, w, h }: Rect, way: Way, scales: boolean): Rect => ({ x: x + way.x, y: y + way.y, w: scales ? w * way.s : w, h: scales ? h * way.s : h });

/** Too little to be seen. */
export const isHome = ({ x, y, s }: Way): boolean => Math.abs(x) < 0.5 && Math.abs(y) < 0.5 && Math.abs(s - 1) < 0.002;

export const isSame = (a: Rect, b: Rect): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** Always both, so that the browser goes from one to the other step by step, as `left` does. */
export const drawn = ({ x, y, s }: Way): string => `translate(${x}px, ${y}px) scale(${s})`;
