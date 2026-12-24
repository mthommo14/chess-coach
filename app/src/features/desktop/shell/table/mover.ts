// One thing on the table, and everything that is ever written to its place. Every thing stands at the corner of the window
// and is drawn where it belongs, so going somewhere never lays the page out again. Nothing is read from the page: where the
// thing is seen follows from its last place and from how far a movement has come.
import type { Place } from '../../geometry';
import { AWAY_MS, DRAWER, LAY_MS } from './pace';
import { drawn, HOME, isHome, isSame, left, seenAt, wayFrom, type Way } from './way';

/** What of an element is written to. */
export type Node = Pick<HTMLElement, 'toggleAttribute'> & {
  readonly style: Pick<CSSStyleDeclaration, 'width' | 'height' | 'transform'>;
  readonly animate?: HTMLElement['animate'];
};

export interface Mover {
  /**
   * Its place is this from now on, and it goes there from where it is seen, or is there `atOnce`. `fresh` is when React has
   * just drawn it for this very size; in a hand's draft of the table a board is only drawn larger or smaller.
   */
  readonly lay: (place: Place, how: { readonly atOnce: boolean; readonly fresh: boolean }) => void;
  /** Somebody has it in the hand, with its corner here in the window. It stays there, whatever becomes of its place. */
  readonly hold: (x: number, y: number) => void;
  /** It goes from the hand to its place. */
  readonly drop: (ms: number, ease: string) => void;
  readonly end: () => void;
}

export function makeMover(node: Node, scales: boolean): Mover {
  let place: Place | null = null;
  /** The width that it was last drawn for. */
  let drawnFor = 0;
  let going: { readonly animation: Animation; readonly way: Way } | null = null;
  let hand: { readonly x: number; readonly y: number } | null = null;

  /** How it is drawn in the window, so far from its place. A board that was drawn for another size makes up for that. */
  const at = (to: Place, way: Way) => drawn({ x: to.x + way.x, y: to.y + way.y, s: scales && drawnFor > 0 ? way.s * (to.w / drawnFor) : way.s });
  /** How far it is from its place now. */
  const now = (): Way => (going ? left(going.way, going.animation.effect?.getComputedTiming().progress ?? 1) : HOME);
  const stop = () => {
    going?.animation.cancel();
    going = null;
  };
  const go = (to: Place, way: Way, ms: number, ease: string) => {
    if (isHome(way) || !node.animate) return;
    const animation = node.animate([{ transform: at(to, way) }, { transform: at(to, HOME) }], { duration: ms, easing: ease });
    const mine = { animation, way };
    going = mine;
    animation.onfinish = () => {
      if (going === mine) going = null;
    };
  };
  const settle = (to: Place) => {
    node.style.transform = at(to, hand ? { x: hand.x - to.x, y: hand.y - to.y, s: 1 } : HOME);
  };

  return {
    lay(to, { atOnce, fresh }) {
      const was = place && seenAt(place, now(), scales);
      if (place && isSame(place, to) && place.away === to.away && (!fresh || !scales || drawnFor === to.w)) {
        if (atOnce) stop();
        return;
      }
      stop();
      // A board has the size that it was drawn for, and the rest is done by its transform.
      if (!scales && place?.w !== to.w) node.style.width = `${to.w}px`;
      if (!scales && place?.h !== to.h) node.style.height = `${to.h}px`;
      place = to;
      if (fresh || drawnFor === 0) drawnFor = to.w;
      // The style sheet hides it, but not before it is over the edge.
      node.toggleAttribute('data-away', to.away === true);
      settle(to);
      if (was && !atOnce && !hand) go(to, wayFrom(was, to, scales), to.away ? AWAY_MS : LAY_MS, DRAWER);
    },
    hold(x, y) {
      stop();
      hand = { x, y };
      if (place) settle(place);
    },
    drop(ms, ease) {
      if (!hand || !place) return;
      const way = { x: hand.x - place.x, y: hand.y - place.y, s: 1 };
      hand = null;
      settle(place);
      if (ms > 0) go(place, way, ms, ease);
    },
    end: stop,
  };
}
