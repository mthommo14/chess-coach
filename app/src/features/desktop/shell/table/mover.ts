// One thing on the table, and everything that is ever written to its place. Every thing stands at the corner of the window
// and is drawn where it belongs, so going somewhere does not lay the page out again. Only a sheet that becomes higher or lower
// is laid out on its way, because it has text on it and cannot be drawn larger. Nothing is read from the page: where the thing
// is seen follows from its last place and from how far a movement has come.
import type { Place, Rect } from '../../geometry';
import type { Foot } from './foot';
import { AWAY_MS, DRAWER, LAY_MS } from './pace';
import { drawn, groundOf, HOME, isHome, isSame, left, seenAt, wayFrom, type Way } from './way';

/** What of an element is written to. */
export type Node = Pick<HTMLElement, 'toggleAttribute'> & {
  readonly style: Pick<CSSStyleDeclaration, 'width' | 'height' | 'transform'>;
  readonly animate?: HTMLElement['animate'];
};

/**
 * `travel`: from where it is seen to its place. `now`: it is there at once. `along`: a hand moves its place under it, and it
 * goes with it at once, while what is left of an earlier way goes on.
 */
export type How = 'travel' | 'now' | 'along';

export interface Mover {
  /**
   * Its place is this from now on. `size` is how wide React has just drawn the boards, which one step back is not how wide
   * they are seen. It is null in a hand's draft of the table, where a board is only drawn larger or smaller.
   */
  readonly lay: (place: Place, how: How, size: number | null) => void;
  /** Where it is seen now, which is not its place while it is on its way. */
  readonly seen: () => Rect | null;
  /** Somebody has it in the hand, with its corner here in the window. It stays there, whatever becomes of its place. */
  readonly hold: (x: number, y: number) => void;
  /** It goes from the hand to its place. */
  readonly drop: (ms: number, ease: string) => void;
  /** It goes to its place from here, wherever it was before. */
  readonly come: (from: Rect, ms: number, ease: string) => void;
  readonly end: () => void;
}

export interface Going {
  readonly animation: Animation;
  readonly way: Way;
  readonly ms: number;
  readonly ease: string;
  readonly begun: number;
}

/**
 * How much of a movement is done. The browser says that only once the page has heard that it is seen, and while the page is
 * at work half of the way can be over by then. Until it says so the time counts since the movement was begun: what is begun
 * now is seen as much later as that was.
 */
export function doneOf({ animation, ms, ease, begun }: Going): number {
  if (animation.startTime !== null) return animation.effect?.getComputedTiming().progress ?? 1;
  const same = new Animation(new KeyframeEffect(null, null, { duration: ms, easing: ease }));
  same.currentTime = performance.now() - begun;
  return same.effect!.getComputedTiming().progress ?? 1;
}

/** `scales` is for a board, `middle` for what stands in the middle of its place, and `foot` for a sheet whose foot stays where it is. */
export function makeMover(node: Node, scales: boolean, middle = false, foot: Foot | null = null): Mover {
  let place: Place | null = null;
  /** The place that it was given last. Something that has left the table keeps this one, and does not lie there. */
  let given: Place | null = null;
  /** The width that it was last drawn for, if it is a board. */
  let drawnFor = 0;
  let going: Going | null = null;
  let hand: { readonly x: number; readonly y: number } | null = null;

  /** How it is drawn in the window, so far from its place. A board that was drawn for another size makes up for that. */
  const at = (to: Place, way: Way) => drawn({ x: to.x + way.x, y: to.y + way.y, s: scales && drawnFor > 0 ? way.s * (to.w / drawnFor) : way.s });
  /** How far it is from its place now. */
  const now = (): Way => (going ? left(going.way, doneOf(going)) : HOME);
  const seen = () => place && seenAt(place, now(), scales);
  const over = () => {
    if (going?.way.ground) node.toggleAttribute('data-turned', false);
    going = null;
  };
  const stop = () => {
    going?.animation.cancel();
    over();
  };
  const go = (to: Place, way: Way, ms: number, ease: string, passed: CSSNumberish = 0) => {
    if (isHome(way) || !node.animate) return;
    const timing = { duration: ms, easing: ease };
    // The style sheet gives the ground of its own to a sheet that lies another way afterwards (page.css).
    if (way.ground) node.toggleAttribute('data-turned', true);
    // Its upper edge goes by `top` when its height changes: the browser puts both on the same whole pixels, so that an edge that
    // stays where it is does not tremble, and neither does what stands there.
    const seenBy = ({ y, tall, ...rest }: Way) => (tall === undefined ? { transform: at(to, { y, ...rest }) } : { transform: at(to, { y: 0, ...rest }), top: `${y}px`, height: `${to.h + tall}px` });
    const animation = way.ground
      ? node.animate([{ transform: groundOf(way) }, { transform: groundOf(HOME) }], { ...timing, pseudoElement: '::before' })
      : node.animate([seenBy(way), seenBy(left(way, 1))], timing);
    if (passed) animation.currentTime = passed;
    const mine = { animation, way, ms, ease, begun: performance.now() - Number(passed) };
    going = mine;
    animation.onfinish = () => {
      if (going === mine) over();
    };
  };
  const settle = (to: Place) => {
    node.style.transform = at(to, hand ? { x: hand.x - to.x, y: hand.y - to.y, s: 1 } : HOME);
  };

  /** One that leaves the table goes over the edge as it lay there, and not in the size that it would have alone. */
  const leaves = (to: Place): Place => (hand || !to.away || !place?.grows ? to : { ...place, x: to.x < 0 ? to.x + to.w - place.w : to.x, away: true });

  return {
    lay(next, how, size) {
      if (given && isSame(given, next) && given.away === next.away && (size === null || !scales || drawnFor === size)) {
        if (how !== 'now') return;
        stop();
        foot?.stop();
        return;
      }
      given = next;
      const to = how === 'travel' ? leaves(next) : next;
      const was = place && { ...seen()!, away: place.away };
      const before = how === 'along' ? going : null;
      const passed = before?.animation.currentTime ?? 0;
      stop();
      // A board has the size that it was drawn for, and the rest is done by its transform.
      if (!scales && place?.w !== to.w) node.style.width = `${to.w}px`;
      if (!scales && place?.h !== to.h) node.style.height = `${to.h}px`;
      place = to;
      if (size !== null) drawnFor = size;
      const way = was && how === 'travel' ? wayFrom(was, to, scales, middle) : null;
      const ms = to.away ? AWAY_MS : LAY_MS;
      foot?.lay(to, way && way.y, ms, DRAWER);
      // The style sheet hides it, but not before it is over the edge.
      node.toggleAttribute('data-away', to.away === true);
      settle(to);
      if (hand) return;
      if (before) go(to, before.way, before.ms, before.ease, passed);
      else if (way) go(to, way, ms, DRAWER);
    },
    seen,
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
    come(from, ms, ease) {
      if (!place || hand) return;
      stop();
      go(place, wayFrom(from, place, scales, middle), ms, ease);
    },
    end() {
      stop();
      foot?.end();
    },
  };
}
