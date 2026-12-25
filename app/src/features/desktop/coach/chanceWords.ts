// What a move in a puzzle that is not the answer does to the player's chances, in words. Pure.
import type { Puzzle } from '@/api/types';
import { goodName, type Chances } from '@/features/puzzle/worth';

import { colorName, other } from '../store/model';

/** So far apart they are worth another look. */
const FAR = 30;

export interface Telling {
  /** Somebody who is new to chess is told no numbers, by the server as little as here. */
  readonly numbers: boolean;
}

export interface TellingGood extends Telling {
  /** The player has left it at that move. */
  readonly over: boolean;
  /** It is not the first move of the answer. */
  readonly later: boolean;
}

/**
 * "Good move: you keep 71%. The best one keeps 80%." The bar beside the board has just gone down from the second of the two to
 * the first, so those are the numbers to name. A best one that mates is said to be a mate, and never which move it is.
 *
 * A longer look can come to other numbers once the move is called good. Where the best one is no better by them, the words say
 * what the move is up from instead. Until that look is over there are no numbers, and nothing is said that they could deny.
 */
export function goodWords(chances: Chances, { orientation, themes }: Pick<Puzzle, 'orientation' | 'themes'>, telling: TellingGood): string {
  const { before, best, after, rough = false } = chances;
  const { over, later } = telling;
  const numbers = telling.numbers && !rough;
  const name = goodName(chances);
  const there = over ? 'There was' : 'There is';
  const own = numbers ? `${name}: you ${over ? 'kept' : 'keep'} ${after}%.` : `${name}.`;
  if (best === 100) {
    if (after < 100) return `${own} ${there} a mate.`;
    return `${name}: it ${over ? 'still led' : 'still leads'} to mate.${themes.includes('mateIn1') ? ` ${there} a mate in one move.` : ''}`;
  }
  if (after >= best) return numbers && after > before ? `${name}: ${after}%, up from ${before}% ${later ? 'when the puzzle began' : `before ${colorName(other(orientation))}'s last move`}.` : own;
  if (numbers) return `${own} The best one ${over ? 'would have kept' : 'keeps'} ${best}%.`;
  return `${own} ${there} a ${!rough && best - after >= FAR ? 'much ' : ''}better one.`;
}

/** What a bad move did, from what the bar said before it. */
export const badWords = ({ best, after }: Chances, { numbers }: Telling): string => (numbers ? `That takes you from ${best}% to ${after}%.` : 'That makes your position worse.');
