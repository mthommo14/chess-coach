// What a move in a puzzle that is not the answer does to the player's chances, in words. Pure.
import type { Puzzle } from '@/api/types';
import { goodName, type Chances } from '@/features/puzzle/worth';

import { colorName, other } from '../store/model';

/** Chances that are so near to each other are not told apart as better and worse. */
const NEAR = 5;
/** So far apart they are worth another look. */
const FAR = 30;

/** What the player had: before the other side's last move, or when the puzzle began, where more has been played since. */
const before = ({ orientation }: Pick<Puzzle, 'orientation'>, later: boolean) => (later ? 'when the puzzle began' : `before ${colorName(other(orientation))}'s last move`);

/**
 * "Good move: 71%, up from 52% before Black's last move." The bar beside the board has just gone down from what the best move
 * is worth, so it says what the number is up from. `later` is for a move that is not the first of the answer.
 */
export function goodWords({ before: had, best, after }: Chances, puzzle: Pick<Puzzle, 'orientation'>, later: boolean): string {
  const then = before(puzzle, later);
  const now = `${goodName({ before: had, best, after })}: `;
  if (after === had) return `${now}still ${after}%, as ${then}.`;
  if (after > had) return `${now}${after}%, up from ${had}% ${then}.`;
  return had - after <= NEAR ? `${now}${after}%, about as much as the ${had}% ${then}.` : `${now}${after}%.`;
}

/** That there is something better, in the words of a puzzle that goes on or is over. A mate in one move is worth its name. */
export function betterWords({ best, after }: Chances, over: boolean): string {
  const there = over ? 'There was' : 'There is';
  return after === 100 ? `${there} a mate in one move.` : `${there} a ${best - after >= FAR ? 'much ' : ''}better one.`;
}

/** What a bad move did, from what the bar said before it. */
export const badWords = ({ best, after }: Chances): string => `That takes you from ${best}% to ${after}%.`;
