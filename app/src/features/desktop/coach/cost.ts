// What the player's moves in a game against Stockfish were worth, by this browser's own quick look at every position. It is
// there without a server, so the hosted copy says it too. Pure.
import { lookedThrough } from '../board/play/kept';
import { chanceOf } from '../format';
import { moveName } from '../store/line';
import { START_FEN, turnOf, type Board } from '../store/model';
import { isAgainst, leadOf, playEnding } from '../store/play';
import type { Telling } from './chanceWords';

/** Moves of both sides together. In a shorter game none cost the most, and the coach has no answer. */
export const WORTH_A_LOOK = 10;
/** So many points of win chance make a move a mistake (docs/api.md). A quick look is not sure of less. */
const COSTLY = 10;
const MOST = 3;

export interface Cost {
  /** "14.Bxf7". */
  readonly move: string;
  /** The player's win chance. */
  readonly before: number;
  readonly after: number;
}

/**
 * The moves of the player that cost the most, the worst first. `scores` has White's score after every move and `first` the
 * one before the first. Null while one of them is missing, and for a game that is going on or is too short.
 */
export function costsOf(board: Board, scores: readonly (number | null)[], first: number | null): readonly Cost[] | null {
  const { line, side } = board;
  if (!isAgainst(board) || playEnding(board) === null || lookedThrough(board).moves.length < WORTH_A_LOOK) return null;
  const all = [line.start === START_FEN ? 0 : first, ...scores];
  if (all.length <= line.moves.length || all.some((score) => score === null)) return null;
  const chances = all.map((score) => chanceOf(score!)[side]);
  return line.moves
    .flatMap(({ san }, at) => {
      const from = line.moves[at - 1]?.fen ?? line.start;
      // The good move of the puzzle that the game goes on from was judged there.
      return at < leadOf(board) || turnOf(from) !== side ? [] : [{ move: moveName(from, san), before: chances[at]!, after: chances[at + 1]! }];
    })
    .filter(({ before, after }) => before - after >= COSTLY)
    .sort((one, two) => two.before - two.after - (one.before - one.after))
    .slice(0, MOST);
}

/** "Of your moves, 14.Bxf7 cost the most: it took you from 62% to 31%." */
export function costWords(costs: readonly Cost[], { numbers }: Telling): string {
  const [worst, ...rest] = costs;
  if (!worst) return 'Stockfish took a quick look: none of your moves gave much away.';
  const next = rest.map(({ move, before, after }) => (numbers ? `${move}, from ${before}% to ${after}%` : move)).join(numbers ? ', and ' : ' and ');
  return `Stockfish took a quick look. Of your moves, ${worst.move} cost the most${numbers ? `: it took you from ${worst.before}% to ${worst.after}%` : ''}.${next && ` After that came ${next}.`}`;
}
