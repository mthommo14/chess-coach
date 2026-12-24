// How a game went, as a small graph in a row: the higher the shape stands, the better for the side at the bottom, in the
// colour of that side's pieces. The red line is the move it turned on.
import { memo } from 'react';

import type { Color, GameGraph } from '@/api/types';

const WIDE = 104;
const HIGH = 26;

/** The edge of the shape, from the middle at the left. A long game has no more points than it has pixels. */
function edgeOf(win: readonly number[]): string {
  const every = Math.ceil(win.length / WIDE);
  return win
    .flatMap((chance, index) => (index % every === 0 || index === win.length - 1 ? [`L${(((index + 1) / win.length) * WIDE).toFixed(1)} ${(HIGH - (chance / 100) * HIGH).toFixed(1)}`] : []))
    .join('');
}

/** `side` is who the chances are of. */
export const Went = memo(function Went({ graph: { win, turned }, side }: { readonly graph: GameGraph; readonly side: Color }) {
  return (
    <svg className={`went of-${side}`} viewBox={`0 0 ${WIDE} ${HIGH}`} preserveAspectRatio="none" aria-hidden>
      <path d={`M0 ${HIGH / 2}${edgeOf(win)}V${HIGH}H0z`} />
      {turned === null ? null : <rect x={((turned / win.length) * WIDE - 1).toFixed(1)} width="2" height={HIGH} />}
    </svg>
  );
});
