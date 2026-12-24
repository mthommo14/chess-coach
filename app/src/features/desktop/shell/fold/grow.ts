// The bar is as long as what it says. When that becomes another length it grows or shrinks to it from its middle: its ground
// goes there with the words cut to it, and what stands at its two ends goes along with them. Nothing in it is laid out more
// than once.
import { useLayoutEffect, useRef } from 'react';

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

/** `root` is the bar with its ground and its words in it. `data-end` is on what stands at the left and at the right end. */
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
    let ends: readonly Animation[] = [];
    let wide = 0;
    const observer = new ResizeObserver(() => {
      const from = shape.seen();
      const to = barOf(bar.offsetWidth);
      // A window that is made smaller takes it along, and a hand that pulls the edge of the board.
      const along = wide !== window.innerWidth || table.isTaken();
      wide = window.innerWidth;
      if (from && Math.abs(from.w - to.w) < 0.5 && !shape.isGoing()) return;
      for (const one of ends) one.cancel();
      ends = [];
      shape.lay(to, to, along || still.current ? null : GROW);
      if (!from || !shape.isGoing()) return;
      const by = from.x - to.x;
      ends = [...words.querySelectorAll<HTMLElement>('[data-end]')].map((one) =>
        one.animate([{ transform: `translateX(${one.dataset.end === 'l' ? by : -by}px)` }, { transform: 'none' }], { duration: GROW.ms, easing: GROW.ease }),
      );
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  return root;
}
