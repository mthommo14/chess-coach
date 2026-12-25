// A shape that grows and shrinks around words that stay where they are: the pill, the menu it becomes, and the page after
// that. The words lie there in their full size and are cut to the shape, so nothing in them moves or is laid out again. The
// ground under them is an empty box of the same size with the shadow, because a shadow would be cut off with the words.
import type { Rect } from '../../geometry';
import { isSame } from '../table/way';

/** A rectangle with round corners: `top` for the two above, `foot` for the two below. */
export interface Box extends Rect {
  readonly top: number;
  readonly foot: number;
}

export const boxOf = ({ x, y, w, h }: Rect, top: number, foot = top): Box => ({ x, y, w, h, top, foot });

/** On the way from one box to another. A curve can go past its end a little, and corners cannot. */
export function boxBetween(a: Box, b: Box, share: number): Box {
  const at = (from: number, to: number) => from + (to - from) * share;
  return { x: at(a.x, b.x), y: at(a.y, b.y), w: at(a.w, b.w), h: at(a.h, b.h), top: Math.max(0, at(a.top, b.top)), foot: Math.max(0, at(a.foot, b.foot)) };
}

/** What is cut away from something that lies at `within`, so that only the box is left of it. */
export const cutTo = (box: Box, within: Rect): string =>
  `inset(${box.y - within.y}px ${within.x + within.w - box.x - box.w}px ${within.y + within.h - box.y - box.h}px ${box.x - within.x}px round ${box.top}px ${box.top}px ${box.foot}px ${box.foot}px)`;

/** Too little to be seen. */
const isNear = (a: Box, b: Box): boolean => (['x', 'y', 'w', 'h', 'top', 'foot'] as const).every((key) => Math.abs(a[key] - b[key]) < 0.5);

/** How long it takes, and how it goes. */
export interface Pace {
  readonly ms: number;
  readonly ease: string;
}

/** Only what is written to of an element. */
export type Part = {
  readonly style: Pick<CSSStyleDeclaration, 'width' | 'height' | 'transform' | 'borderRadius' | 'clipPath'>;
  readonly animate?: HTMLElement['animate'];
};

export interface Shape {
  /**
   * From where it is seen to this box, or at once without a pace. `within` is where the words lie, in the same measure. Said
   * again on the way there it changes nothing.
   */
  readonly lay: (to: Box, within: Rect, pace?: Pace | null) => void;
  /** It is seen here from now on, and goes from here. */
  readonly from: (box: Box) => void;
  /** Where it is seen now. Null before it was ever laid. */
  readonly seen: () => Box | null;
  readonly isGoing: () => boolean;
  /** The words are whole again. Only for a shape that has arrived. */
  readonly whole: () => void;
}

const ground = (box: Box) => ({
  transform: `translate(${box.x}px, ${box.y}px)`,
  width: `${box.w}px`,
  height: `${box.h}px`,
  borderRadius: `${box.top}px ${box.top}px ${box.foot}px ${box.foot}px`,
});

/** `under` gives the ground, where there is one. `arrived` is called when it is there, and not when it was turned round. */
export function makeShape(words: Part, under: () => Part | null, arrived: () => void = () => undefined): Shape {
  let at: Box | null = null;
  /** Where it was sent last, and what it is cut out of there. */
  let sent: { readonly to: Box; readonly within: Rect } | null = null;
  let going: { readonly from: Box; readonly to: Box; readonly all: readonly Animation[] } | null = null;

  const seen = () => (going ? boxBetween(going.from, going.to, going.all[0]!.effect?.getComputedTiming().progress ?? 1) : at);
  const stop = () => {
    for (const one of going?.all ?? []) one.cancel();
    going = null;
  };
  return {
    seen,
    isGoing: () => going !== null,
    from(box) {
      stop();
      at = box;
      sent = null;
    },
    lay(to, within, pace = null) {
      if (sent && isNear(sent.to, to) && isSame(sent.within, within) && (pace || !going)) return;
      const from = seen();
      const box = under();
      stop();
      at = to;
      sent = { to, within };
      words.style.clipPath = cutTo(to, within);
      if (box) Object.assign(box.style, ground(to));
      if (!pace || pace.ms <= 0 || !from || isNear(from, to) || !words.animate) return arrived();
      const how = { duration: pace.ms, easing: pace.ease };
      const all = [words.animate([{ clipPath: cutTo(from, within) }, { clipPath: cutTo(to, within) }], how)];
      if (box?.animate) all.push(box.animate([ground(from), ground(to)], how));
      const mine = { from, to, all };
      going = mine;
      all[0]!.onfinish = () => {
        if (going !== mine) return;
        going = null;
        arrived();
      };
    },
    whole() {
      words.style.clipPath = '';
    },
  };
}
