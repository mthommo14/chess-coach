// The bar is as long as what it says. When that becomes another length it grows or shrinks to it from its middle: its ground
// goes there with the words cut to it, and what stands at its two ends goes along with them. Nothing in it is laid out more
// than once.
import { useLayoutEffect, useRef } from 'react';

import { PILL } from '../../geometry';
import { isStill, QUICK } from '../table/pace';
import { boxOf, makeShape, type Box } from './shape';

/** `tokens.css` has the same as `--move` and `--out`. */
const GROW = { ms: 180, ease: QUICK };

/** Measured from its middle, which stays where it is. */
const barOf = (w: number): Box => boxOf({ x: -w / 2, y: 0, w, h: PILL }, PILL / 2);

/** `root` is the bar with its ground and its words in it. `data-end` is on what stands at the left and at the right end. */
export function useGrowing() {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = root.current!;
    const place = bar.parentElement!;
    const words = bar.querySelector<HTMLElement>(':scope > .bar')!;
    const shape = makeShape(words, () => bar.querySelector<HTMLElement>(':scope > .ground'), () => shape.whole());
    let ends: readonly Animation[] = [];
    let room = 0;
    const observer = new ResizeObserver(() => {
      const from = shape.seen();
      const to = barOf(bar.offsetWidth);
      // A window that is made smaller takes it along.
      const still = room !== place.clientWidth || isStill();
      room = place.clientWidth;
      if (from && Math.abs(from.w - to.w) < 0.5 && !shape.isGoing()) return;
      for (const one of ends) one.cancel();
      ends = [];
      shape.lay(to, to, still ? null : GROW);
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
