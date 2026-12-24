// The bar is as long as what it says. When that becomes another length it grows or shrinks to it from its middle: its ground
// goes there with the words cut to it, and what stands on it goes along, the further the nearer it is to an end, so that
// nothing lies over anything else on the way. Nothing in it is laid out more than once.
import { useLayoutEffect, useRef, type RefObject } from 'react';

import { PILL } from '../../geometry';
import { isStill, QUICK } from '../table/pace';
import { table } from '../table/things';
import { boxOf, makeShape, type Box } from './shape';

/** `tokens.css` has the same as `--move` and `--out`. */
const GROW = { ms: 180, ease: QUICK };

/** Measured from its middle, which stays where it is. */
const barOf = (w: number): Box => boxOf({ x: -w / 2, y: 0, w, h: PILL }, PILL / 2);

let now: () => Box | null = () => null;
/** How long the bar is seen to be, which is not its length while it grows, nor before it has been laid out for new words. */
export const barSeen = (): number => now()?.w ?? 0;

/** So far from its ends stands what is in it. `pill.css` has the same. */
const EDGE = 4;

/**
 * Where a thing with its middle at `middle` in a bar of `to` stands while that is seen as long as `from`: all of it nearer
 * together or further apart, and nothing over an end. Measured from the middle of the bar.
 */
export function standsAt(middle: number, wide: number, from: number, to: number): number {
  const most = Math.max(0, (from - wide) / 2 - EDGE);
  return Math.min(most, Math.max(-most, (middle * from) / to));
}

/** Everything that stands on the bar. */
const thingsOf = (bar: Element) => [...bar.querySelectorAll<HTMLElement>('.menu-of, .mid > *, .ends > *')];

/**
 * One button of the bar is there or not. When that changes, what is left goes to its new place from where it stood, in the
 * time in which the bar grows, and what is new fades in.
 */
export function useMakesRoom(root: RefObject<HTMLElement | null>, there: boolean) {
  const was = useRef(there);
  const stood = useRef<ReadonlyMap<Element, number>>(new Map());
  useLayoutEffect(() => {
    const things = thingsOf(root.current!);
    if (was.current !== there && !isStill()) {
      for (const one of things) {
        const from = stood.current.get(one);
        one.animate?.(from === undefined ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateX(${from - one.offsetLeft}px)` }, { transform: 'none' }], { duration: GROW.ms, easing: GROW.ease });
      }
    }
    was.current = there;
    // Asked in the next frame, when it is known anyway.
    const frame = requestAnimationFrame(() => (stood.current = new Map(things.map((one) => [one, one.offsetLeft]))));
    return () => cancelAnimationFrame(frame);
  });
}

/** `root` is the bar with its ground and its words in it. */
export function useGrowing() {
  const root = useRef<HTMLDivElement>(null);
  /** Whether what was done last is there at once. Asked as it is done, because the new length is known a little later. */
  const still = useRef(false);
  useLayoutEffect(() => {
    still.current = isStill();
  });
  useLayoutEffect(() => {
    const bar = root.current!;
    const words = bar.querySelector<HTMLElement>(':scope > .bar')!;
    const shape = makeShape(words, () => bar.querySelector<HTMLElement>(':scope > .ground'), () => shape.whole());
    now = shape.seen;
    let parts: readonly Animation[] = [];
    let wide = 0;
    const observer = new ResizeObserver(() => {
      // It is not on the page, as when that is printed, and has no length to go to.
      if (bar.offsetWidth === 0) return;
      const from = shape.seen();
      const to = barOf(bar.offsetWidth);
      // A window that is made smaller takes it along, and a hand that pulls the edge of the board.
      const along = wide !== window.innerWidth || table.isTaken();
      wide = window.innerWidth;
      if (from && Math.abs(from.w - to.w) < 0.5 && !shape.isGoing()) return;
      for (const one of parts) one.cancel();
      parts = [];
      shape.lay(to, to, along || still.current ? null : GROW);
      if (!from || !shape.isGoing()) return;
      const { left, width } = bar.getBoundingClientRect();
      parts = thingsOf(words).map((one) => {
        const it = one.getBoundingClientRect();
        const middle = it.left + it.width / 2 - left - width / 2;
        return one.animate([{ transform: `translateX(${standsAt(middle, it.width, from.w, to.w) - middle}px)` }, { transform: 'none' }], { duration: GROW.ms, easing: GROW.ease });
      });
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  return root;
}
