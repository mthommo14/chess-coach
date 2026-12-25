// A sheet that is taken by its head and carried: to the other side of the board, over or under the other sheet, or over the
// edge of the window. It is in the hand, and everything else makes room for where it would lie.
import type { Moved } from '../../geometry';
import { kept, withSheet } from './kept';
import { carried, isOverTheEdge } from './moving';
import { DOWN_MS, QUICK } from './pace';
import { table } from './things';
import { usePulled } from './usePulled';

/** A press is never quite still. */
const STILL = 6;

const isSameLie = (a: Moved, b: Moved) => a.first === b.first && a.talk.side === b.talk.side && a.score.side === b.score.side && a.talk.open === b.talk.open && a.score.open === b.score.open;

export function useCarried(name: 'talk' | 'score') {
  return usePulled(
    () => {
      const plan = table.plan();
      const mover = table.mover(name);
      // It can be caught on its way.
      const from = mover?.seen();
      if (!plan || !from || !mover || plan.hold !== 'table') return null;
      const { board, beside } = plan.things;
      const left = board?.x ?? 0;
      const last = beside ?? board;
      const middle = (left + (last ? last.x + last.w : plan.frame.width)) / 2;
      const before = kept.get();
      let now = before;
      return {
        cursor: 'grabbing',
        to: (by, at) => {
          const next = isOverTheEdge(at.x, plan.frame) ? withSheet(before, name, false) : carried(name, at, middle, plan, before);
          if (!isSameLie(next, now)) {
            now = next;
            table.lay(table.draft(now), 'travel');
          }
          // It is as wide as where it would lie, and the hand keeps the same part of its head.
          const width = table.plan()?.things[name]?.w ?? from.w;
          const grip = at.x - by.x - from.x;
          mover.hold(at.x - (grip * width) / from.w, from.y + by.y);
          return true;
        },
        end: (done) => {
          table.release(() => done && !isSameLie(now, before) && kept.set(now));
          mover.drop(DOWN_MS, QUICK);
        },
      };
    },
    { after: STILL, on: (target) => target.closest('button, input, .menu') === null },
  );
}
