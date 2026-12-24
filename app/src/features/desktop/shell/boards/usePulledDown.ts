// A hanging board in the hand. Along the edge the others make room for it. Pulled down, one of the open thread lies beside
// the board on the table, which makes room for it while it is in the hand; one of another thread is opened.
import { useRef } from 'react';

import type { Plan, Rect, SideOf } from '../../geometry';
import { table } from '../table/things';
import { usePulled } from '../table/usePulled';
import { placeAt } from './edge';
import { cards, rectOf } from './forward';

/** One that is in the hand, and what would come of it if it was let go. */
export interface Held {
  readonly id: string;
  /** Its place along the edge, counted without itself. */
  readonly to: number;
  /** It is off the edge. */
  readonly off: boolean;
  /** Where it would lie on the table. */
  readonly room: { readonly side: SideOf; readonly at: Rect } | null;
}

/** A press is never quite still, and this far down it is off the edge. */
const STILL = 6;
const OFF = 48;

const middleOf = ({ x, w }: Rect) => x + w / 2;

/** The table with room for one more board on this side, and that room. The one that lies there alone goes to the other side. */
function withRoom(side: SideOf, alone: boolean): { readonly plan: Plan; readonly at: Rect } {
  const plan = table.draft(null, { two: side });
  const { board, beside } = plan.things;
  return { plan: alone && side === 'l' ? { ...plan, things: { ...plan.things, board: beside } } : plan, at: (side === 'l' ? board : beside)! };
}

export function usePulledDown({ id, row, fixed = false, beside, onHeld, onHang, onLay, onOpen }: {
  readonly id: string;
  /** All that hang in its row, with it. */
  readonly row: readonly string[];
  /** It hangs where it hangs. */
  readonly fixed?: boolean;
  /** It can lie beside the board on the table. */
  readonly beside: boolean;
  readonly onHeld: (held: Held | null) => void;
  readonly onHang: (to: number) => void;
  readonly onLay: (side: SideOf) => void;
  readonly onOpen: () => void;
}) {
  /** A click follows on the end of a pull, and is none. */
  const pulled = useRef(false);
  const { onPointerDown } = usePulled(
    () => {
      const card = cards.node(id);
      const plan = table.plan();
      if (fixed || !card || !plan?.things.board || plan.hold !== 'table') return null;
      const from = rectOf(card);
      const others = row.filter((one) => one !== id);
      const { board, beside: second } = plan.things;
      const middle = (board.x + (second ?? board).x + (second ?? board).w) / 2;
      const first: Held = { id, to: row.indexOf(id), off: false, room: null };
      let now = first;
      pulled.current = true;
      onHeld(now);
      return {
        cursor: 'grabbing',
        to: (by, { x }) => {
          card.style.transform = `translate(${from.x + by.x}px, ${from.y + by.y}px)`;
          const off = by.y > OFF;
          const to = off ? first.to : placeAt(middleOf(from) + by.x, others.flatMap((one) => cards.placeOf(one) ?? []).map(middleOf));
          const side = off && beside ? (x < middle ? 'l' : 'r') : null;
          if (to === now.to && off === now.off && side === (now.room?.side ?? null)) return true;
          const made = side && withRoom(side, second === null);
          if (side !== (now.room?.side ?? null)) table.lay(made ? made.plan : table.draft(null), 'travel');
          now = { id, to, off, room: side && made ? { side, at: made.at } : null };
          onHeld(now);
          return true;
        },
        end: (done) => {
          const place = rectOf(card);
          card.style.removeProperty('transform');
          setTimeout(() => (pulled.current = false));
          table.release(() => {
            onHeld(null);
            if (!done) return;
            if (!now.off) {
              if (now.to !== first.to) onHang(now.to);
              return;
            }
            if (now.room) onLay(now.room.side);
            else onOpen();
            cards.comesFrom(place);
          });
          if (!done || !now.off) cards.drop(id, place);
          else if (now.room) cards.stays(id);
        },
      };
    },
    { after: STILL },
  );
  return { onPointerDown, isPulled: () => pulled.current };
}
