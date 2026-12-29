// The foot of a phone's sheet: the answers to press and the text box. The sheet has its full height as soon as it is pulled,
// so its lower edge goes under that of the window and would take them along. They stay at the foot of the window meanwhile,
// the words go under them, and only the head of the sheet pushes them out. Like everything on the table they are moved by a
// transform, so nothing is laid out again for it.
import type { Place } from '../../geometry';
import { doneOf, type Going } from './mover';

export interface Foot {
  /**
   * The sheet has the size of this place now, and nothing else has been written yet. `way` is how far under its place it is
   * seen when it travels there, and null where it is there at once.
   */
  readonly lay: (to: Place, way: number | null, ms: number, ease: string) => void;
  /** What is on its way is there at once. */
  readonly stop: () => void;
  readonly end: () => void;
}

export function makeFoot(sheet: HTMLElement): Foot {
  let node: HTMLElement | null = null;
  /** The place of the sheet, while that is one that rises. */
  let place: Place | null = null;
  /** How far it is drawn from where the page has it, and where its upper edge is in the window by that. */
  let lift = 0;
  let top = 0;
  let going: Going | null = null;

  const seen = () => top + (going ? going.way.y * (1 - doneOf(going)) : 0);
  // Answers come and go while the sheet rests. When it is laid next the page has other ones already, and it is too late to
  // ask where these were.
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    if (place && node?.isConnected) top = place.y + node.offsetTop + lift;
  });
  const watch = (foot: HTMLElement | null) => {
    if (foot === node) return;
    sizes?.disconnect();
    if (foot) sizes?.observe(foot);
    node = foot;
  };
  /** The style sheet gives it paper to stand on while it is not where the page has it (pull.css). */
  const mark = () => node?.toggleAttribute('data-stands', going !== null || lift !== 0);
  const stop = () => {
    if (!going) return;
    going.animation.cancel();
    going = null;
    mark();
  };
  const stand = (by: number) => {
    lift = by;
    node!.style.transform = by === 0 ? '' : `translateY(${by}px)`;
  };

  return {
    lay(to, way, ms, ease) {
      const was = place && node?.isConnected ? seen() : null;
      stop();
      if (!to.rises) {
        if (place && node) stand(0);
        mark();
        place = null;
        return;
      }
      place = to;
      watch(sheet.querySelector<HTMLElement>(':scope > .foot'));
      if (!node) return;
      const inSheet = node.offsetTop;
      const underHead = sheet.querySelector<HTMLElement>(':scope > .middle')!.offsetTop - inSheet;
      stand(Math.max(underHead, -(to.sunk ?? 0)));
      top = to.y + inSheet + lift;
      // With other answers it is higher or lower than it was, and goes to its place by its upper edge, as the sheet does.
      const from = way === null || was === null ? lift : Math.max(underHead, was - to.y - way - inSheet);
      if (Math.abs(from - lift) >= 0.5 && typeof node.animate === 'function') {
        const animation = node.animate([{ transform: `translateY(${from}px)` }, { transform: `translateY(${lift}px)` }], { duration: ms, easing: ease });
        const mine: Going = { animation, way: { x: 0, y: way! + from - lift, s: 1 }, ms, ease, begun: performance.now() };
        going = mine;
        animation.onfinish = () => {
          if (going === mine) stop();
        };
      }
      mark();
    },
    stop,
    end() {
      stop();
      sizes?.disconnect();
    },
  };
}
