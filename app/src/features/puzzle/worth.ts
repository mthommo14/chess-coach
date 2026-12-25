// What a move in a puzzle is worth that is not the answer, by what it does to the chances of whoever solves it. A move that
// keeps what they had before the other side's last move, and does not throw the game away, is good enough. Pure.
import type { Puzzle } from '@/api/types';

/** In whole percent, for the side that solves. Only a mate that cannot be stopped is 100, and only being mated is 0. */
export interface Chances {
  /** Before the other side's last move, or in the puzzle's own position when nobody knows that move. */
  readonly before: number;
  /** In the position the move was made in, for whoever finds the best one. */
  readonly best: number;
  readonly after: number;
  /** Seen on a short look, of a move that is good. That settles what the move is worth and is called, and nobody is told the numbers. */
  readonly rough?: true;
  /** What the move was called on that look. The numbers of the full one do not change it. */
  readonly called?: string;
}

/** `right` is as good as the answer, and `good` leaves a better move to find. */
export type Worth = 'right' | 'good' | 'bad';

/** Two chances that are not further apart than this count as the same. */
const SAME = 5;
/** From here on the two sides are about level. */
const LEVEL = 45;

const MATE = 100;
const MATED = 0;

/** Of a move that is neither the answer nor checkmate: where there is a mate in one move, none of the others is right. */
export function worthOf({ before, best, after }: Chances, { themes }: Pick<Puzzle, 'themes'>): Worth {
  if (after === MATED && before > MATED) return 'bad';
  // Winning by a lot is not yet a mate, however near the two numbers are.
  const right = best === MATE ? after === MATE && !themes.includes('mateIn1') : after >= best - SAME;
  if (right) return 'right';
  // Who stood badly loses nothing by nearly any move, so there it has to keep more than half of what could be had.
  const holds = after >= LEVEL || after > best / 2;
  return after >= before - SAME && holds ? 'good' : 'bad';
}

/** What a good move is called. One that lost a little is let pass, and nobody is praised for it. */
export const goodName = (chances: Chances | undefined): string => chances?.called ?? (chances && chances.after < chances.before ? 'Good enough' : 'Good move');
