// A puzzle that is on the board before there is a set with it: the page of puzzles shows one, and a move on it, a press or
// a question begins it. The set takes the server some seconds, so the move stands on the board meanwhile, and the
// puzzle goes on under it as if it had been there all along. Pure.
import type { Color, PuzzleSet, PuzzleStart, TrainingSetRequest } from '@/api/types';
import { samePlace, sessionAt } from '@/features/puzzle/session';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import { extend } from './line';
import { newBoard, turnOf, type Board, type Waiting } from './model';
import { actOnPuzzle, withPuzzle } from './subjects';

/** Where a waiting puzzle stands: the server's own pick, or the position of a move the player missed. */
export type Start = Pick<PuzzleStart, 'puzzle_id' | 'fen' | 'last_move'> & { readonly orientation?: Color };

/** `makes` is the set that it begins, and null for the brilliant move of the day, which has one of its own. */
export function waitingBoard(id: string, title: string, start: Start, makes: TrainingSetRequest | null): Board {
  const side = start.orientation ?? turnOf(start.fen);
  const last = start.last_move;
  const waits: Waiting = { puzzle: start.puzzle_id, last: last ? { from: last.slice(0, 2), to: last.slice(2, 4) } : null, makes, tried: null, failed: false };
  // How many there are to be is known before they are here. The brilliant move of the day is one by itself.
  const count = makes && 'count' in makes ? (makes.count ?? 1) : 1;
  return newBoard(
    id,
    // The set gets its own name for it, so the same position another day is another thread.
    { kind: 'puzzles', id: `new:${start.puzzle_id}`, title, count, done: 0, session: null, resume: null, waits },
    { side, orientation: side, line: { start: start.fen, moves: [], cursor: 0 } },
  );
}

export const waitingOf = ({ subject }: Board): Waiting | null => (subject.kind === 'puzzles' ? subject.waits : null);

const withWaits = (board: Board, change: Partial<Waiting>): Board =>
  board.subject.kind === 'puzzles' && board.subject.waits ? { ...board, subject: { ...board.subject, waits: { ...board.subject.waits, ...change } } } : board;

/** The player's move, which is judged once the set is here. */
export function waitingTry(board: Board, uci: string): Board {
  const line = waitingOf(board)?.tried === null ? extend(board.line, uci, 'me') : null;
  return line ? withWaits({ ...board, line }, { tried: uci, failed: false }) : board;
}

/** The set is here: its first puzzle goes on from the same position, and the move that was made is the first try at it. */
export function waitingBegun(board: Board, set: PuzzleSet, now: number): Board {
  const waits = waitingOf(board);
  if (!waits) return board;
  const fresh = withPuzzle(board, sessionAt({ set, progress: EMPTY_PROGRESS }, 0, now));
  // It is about another position only when the server chose otherwise, and then it begins like any set.
  if (!set.puzzles[0] || !samePlace(set.puzzles[0].fen, board.line.start)) return fresh;
  const same = { ...actOnPuzzle(fresh, { type: 'lead_in_played', now }), orientation: board.orientation, trial: board.trial, show: board.show, last: board.last };
  return waits.tried ? actOnPuzzle(same, { type: 'move', uci: waits.tried, now }) : same;
}

/** There is no set, so the move is taken back, and the next one asks again. */
export const waitingFailed = (board: Board): Board => (waitingOf(board) ? withWaits({ ...board, line: { ...board.line, moves: [], cursor: 0 } }, { tried: null, failed: true }) : board);
