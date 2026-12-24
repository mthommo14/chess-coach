// The boards that the coach lays beside another: whether the thread has one with the same on it already, which board it is to
// be seen beside, and what that one shows. Pure.
import type { PlayedMove } from '@/features/puzzle/puzzleMachine';

import { hold, placeIn, shownLine } from './line';
import type { Board, Line, Thread } from './model';
import { pairOf } from './threads';

/** It was laid for one position or one line, and has the name of that. */
const isLaid = ({ subject, opponent, name }: Board): boolean => subject.kind === 'play' && opponent === null && name !== null;

type Moves = readonly Pick<PlayedMove, 'uci'>[];
const beginsWith = (moves: Moves, first: Moves): boolean => first.every(({ uci }, index) => uci === moves[index]?.uci);

/**
 * The board of the thread that has the same on it already: the same line, as far as the shorter of the two goes, or the same
 * position alone. What the player has played on after it makes no other board of it.
 */
export const laidAlready = (boards: readonly Board[], { start, moves }: Pick<Line, 'start' | 'moves'>): Board | null =>
  boards.find(
    (board) =>
      isLaid(board) &&
      board.line.start === start &&
      board.line.moves.some(({ by }) => by === 'coach') === moves.length > 0 &&
      (beginsWith(board.line.moves, moves) || beginsWith(moves, board.line.moves)),
  ) ?? null;

/** The first of these boards that this position is from. */
export const boardWith = (boards: readonly Board[], fen: string): Board | null => boards.find((one) => [one.line, shownLine(one)].some((line) => placeIn(line, fen) !== -1)) ?? null;

/**
 * A finished game goes to the move that a line laid beside it stands in place of, so that there is something to compare it
 * with. Where the player tries something on it, or it shows something, it stays as it is.
 */
export function facing(board: Board, { start, moves }: Pick<Line, 'start' | 'moves'>): Board {
  const from = moves.length === 0 ? -1 : placeIn(board.line, start);
  const isThere = from === -1 || from === board.line.moves.length || board.line.cursor === from || board.line.cursor === from + 1;
  return board.subject.kind !== 'game' || board.trial || board.show || isThere ? board : { ...hold(board), line: { ...board.line, cursor: from + 1 } };
}

/**
 * The board that a laid one lies beside: the one that was asked at. If that was laid for the same position itself, beside the
 * board that the position is from, it makes room for the new one, because each of the two is to be compared with that.
 */
export function besideWhat(thread: Pick<Thread, 'boards' | 'active' | 'pair'>, asked: string, laid: string, fen: string): string | null {
  const at = thread.boards.find(({ id }) => id === asked);
  const other = thread.boards.find(({ id }) => id !== asked && pairOf(thread)?.includes(id));
  if (asked === laid) return (other ?? boardWith(thread.boards.filter(({ id }) => id !== laid), fen))?.id ?? null;
  return at && isLaid(at) && at.line.start === fen && other && other.id !== laid && boardWith([other], fen) ? other.id : asked;
}
