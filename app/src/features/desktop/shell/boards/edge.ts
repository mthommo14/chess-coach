// Where each board hangs along the far edge, in pixels from the left. Pure. Only what has room hangs there on a table; on a
// phone the row goes on past the edge of the window, and a finger pulls it along.
import { clamp, GAP } from '../../geometry';

/** The small boards, with whole pixels to a square. `rail.css` has the height of the lip. */
export const CARD = 136;
const LEAST_ON_PHONE = 120;
export const LIP = 27;
/** Between two boards, and after those of the open thread. */
const BESIDE = 6;
const AFTER = 22;
const AFTER_ON_PHONE = 10;
/** Where the first one hangs on a phone. */
const MARGIN = 8;
/** What stands beside them: the button for something new, and the one for all of them. */
const NEW = 34;
export const ALL = 124;
/** On a phone, as far as the sign of the first reaches, and the button of the second (`rail.css`). */
const ENDS_ON_PHONE = 26 + 48;
/** So much of each is still seen where a thread has more boards than hang beside each other. */
const LEAST_SEEN = 60;
/** The boards of the open thread leave room for so many others. */
const LEFT_FOR_OTHERS = 2;
/** The other boards of a thread look out from behind its first one, so many of them and so far. */
const MOST_BEHIND = 2;
export const BEHIND = { x: 5, y: 3 } as const;
/** So many threads are worth a finger's way along the edge. The rest are one press away. */
const MOST_ON_PHONE = 12;

export interface Hanging {
  /** The board. */
  readonly id: string;
  readonly x: number;
  /** How many hang in front of it. */
  readonly behind: number;
}

export interface Edge {
  /** The width of each. */
  readonly w: number;
  /** The boards of the open thread that are there. */
  readonly own: readonly Hanging[];
  /** For each of the others that has room, its boards from the front to the back. */
  readonly others: readonly (readonly Hanging[])[];
  /** Where the button for something new stands. */
  readonly plus: number;
}

/** `own` are the boards of the open thread, with the one that is on the table, and `others` the boards of each other thread, the first in front. */
export function edgeOf({ width, phone, own, on, others }: { readonly width: number; readonly phone: boolean; readonly own: readonly string[]; readonly on: string; readonly others: readonly (readonly string[])[] }): Edge {
  // Two threads, the button for something new and the one for all boards are in sight on a phone as well.
  const two = (width - MARGIN - AFTER_ON_PHONE - BESIDE - ENDS_ON_PHONE) / 2;
  const w = phone ? clamp(Math.floor(two / 8) * 8, LEAST_ON_PHONE, CARD) : CARD;
  const from = phone ? MARGIN : GAP;
  const end = phone ? Infinity : width - GAP - ALL - NEW;
  const full = w + BESIDE;
  const piles = (phone ? others.slice(0, MOST_ON_PHONE) : others).map((boards) => boards.slice(0, 1 + MOST_BEHIND));
  const wide = (pile: readonly string[]) => full + (pile.length - 1) * BEHIND.x;
  const apart = piles.length > 0 ? (phone ? AFTER_ON_PHONE : AFTER) - BESIDE : 0;

  const forOthers = piles.slice(0, LEFT_FOR_OTHERS).reduce((sum, pile) => sum + wide(pile), apart);
  const room = Math.max(full, end - from - forOthers);
  // More of them than have room hang one over the other, like tiles, and what does not fit even so is left to all boards.
  const step = own.length < 2 ? full : clamp(Math.floor((room - full) / (own.length - 1)), LEAST_SEEN, full);
  const fit = phone ? own.length : Math.min(own.length, Math.floor((room - full) / step) + 1);
  const first = clamp(own.indexOf(on) - Math.floor(fit / 2), 0, own.length - fit);
  const mine = own.slice(first, first + fit).map((id, index): Hanging => ({ id, x: from + index * step, behind: 0 }));

  let x = mine.length > 0 ? mine.at(-1)!.x + full + apart : from;
  const rest: (readonly Hanging[])[] = [];
  for (const pile of piles) {
    if (x + wide(pile) > end) break;
    rest.push(pile.map((id, behind) => ({ id, x: x + behind * BEHIND.x, behind })));
    x += wide(pile);
  }
  return { w, own: mine, others: rest, plus: rest.length > 0 ? x : x - apart };
}

/** The place in a row that something belongs to which is held with its middle here. `middles` are those of the others, from the left. */
export const placeAt = (middle: number, middles: readonly number[]): number => middles.filter((one) => one < middle).length;
