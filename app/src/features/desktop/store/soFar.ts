// How the position of a puzzle came about: the moves of the player's own game up to it. On the board they stand before the
// puzzle's own moves, so that one steps back through them like through any game. They are looked up again with each set, so
// nothing that is written down or sent has them. Pure.
import type { Puzzle } from '@/api/types';
import type { PlayedMove, PuzzleState } from '@/features/puzzle/puzzleMachine';
import { samePlace } from '@/features/puzzle/session';

import { lineFrom } from './line';
import type { Board, Line } from './model';

const NONE: readonly PlayedMove[] = [];
/** To play a game through takes some milliseconds, and each move in a puzzle asks for it. */
const known = new WeakMap<NonNullable<Puzzle['game_so_far']>, readonly PlayedMove[]>();

/** The moves before the puzzle begins. None where they are not known, or do not lead to its position. */
function movesUpTo({ puzzle: { game_so_far: game }, startFen }: Pick<PuzzleState, 'puzzle' | 'startFen'>): readonly PlayedMove[] {
  if (!game || game.moves.length === 0) return NONE;
  const found = known.get(game);
  if (found) return found;
  const { moves } = lineFrom(game.start_fen, game.moves.map((uci) => ({ uci })), 'puzzle');
  const last = moves.at(-1);
  // The puzzle's own way to write the position, so that it is one and the same on the board.
  const leads = last !== undefined && moves.length === game.moves.length && samePlace(last.fen, startFen) ? [...moves.slice(0, -1), { ...last, fen: startFen }] : NONE;
  known.set(game, leads);
  return leads;
}

/** What lies on the board of a puzzle: the game up to it, and then what was played in it. */
export function wholeLine(state: Pick<PuzzleState, 'puzzle' | 'startFen' | 'played'>): Pick<Line, 'start' | 'moves'> {
  const before = movesUpTo(state);
  return before.length === 0 ? { start: state.startFen, moves: state.played } : { start: state.puzzle.game_so_far!.start_fen, moves: [...before, ...state.played] };
}

const puzzleOn = ({ subject }: Board): PuzzleState | null => (subject.kind === 'puzzles' ? (subject.session?.puzzle ?? null) : null);

/** How many moves of the line are from before the puzzle on the board. */
export function movesBefore(board: Board): number {
  const puzzle = puzzleOn(board);
  return puzzle ? movesUpTo(puzzle).length : 0;
}

/** The puzzle's own part of the line, as it is written down. */
export function ownLine(board: Board): Line {
  const puzzle = puzzleOn(board);
  const before = movesBefore(board);
  return puzzle && before > 0 ? { start: puzzle.startFen, moves: board.line.moves.slice(before), cursor: Math.max(0, board.line.cursor - before) } : board.line;
}

/** The player goes through the game that led to the puzzle: what is on the board is not the question. */
export const isInGameBefore = (board: Board): boolean => !board.show && !board.trial && board.line.cursor < movesBefore(board);

/** Where a puzzle waits for the player. */
const ASKS: ReadonlySet<string | undefined> = new Set(['solving', 'choosing']);

/** A puzzle is still to be solved, and the board shows something from before the question. */
export function isBeforeQuestion(board: Board): boolean {
  return ASKS.has(puzzleOn(board)?.phase) && !board.show && !board.trial && board.line.cursor < board.line.moves.length;
}
