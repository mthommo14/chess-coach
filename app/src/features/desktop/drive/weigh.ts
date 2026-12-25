// What a move in a puzzle is worth that is not the answer, as the browser's Stockfish sees it. The puzzle and the position
// before it are looked at while the player thinks, so that only their move is left. Pure.
import { isFinished, playUci, type PuzzleState } from '@/features/puzzle/puzzleMachine';
import type { Chances } from '@/features/puzzle/worth';

import { analysisOf, FULL_DEPTH, type EngineState } from '../engine/engine';
import { chanceOf } from '../format';
import { isOver } from '../store/line';
import { START_FEN, turnOf, type Board } from '../store/model';
import { actOnPuzzle, sessionOf } from '../store/subjects';

/** The move is seen to arrive before anything is said of it. */
const LEAST_MS = 500;
/** So long it waits for all that Stockfish can say. After that a shorter look is enough. */
const PATIENT_MS = 2500;
const ENOUGH_DEPTH = 13;
/** After that only the answer counts. */
const LONGEST_MS = 8000;

const puzzleOn = ({ subject, show, trial }: Board): PuzzleState | null => (subject.kind === 'puzzles' && !show && !trial ? (subject.session?.puzzle ?? null) : null);

/** The positions that say what a move in the puzzle on the board is worth, in the order in which they are needed. */
export function toWeigh(board: Board): readonly string[] {
  const puzzle = puzzleOn(board);
  if (!puzzle || puzzle.revealed || isFinished(puzzle)) return [];
  const { phase, fen, startFen, other } = puzzle;
  if (phase === 'weighing') return [fen, other!.fen, startFen];
  return phase === 'solving' || phase === 'replying' ? [fen, startFen] : [];
}

/**
 * White's chance in a position as the words about the last move in the puzzle say it, whatever Stockfish comes to later or on
 * another device. Null where they say nothing of it, or that it is mate, which the board says in its own words.
 */
export function toldOf(board: Board, fen: string): number | null {
  const puzzle = sessionOf(board)?.puzzle;
  const last = puzzle?.other ?? puzzle?.wrongMoves.at(-1);
  if (!last?.chances) return null;
  const { before, best, after } = last.chances;
  const chance = fen === last.fen ? best : fen === puzzle!.startFen ? before : fen === playUci(last.fen, last.uci)?.fen ? after : null;
  if (chance === null || chance === 100 || chance === 0) return null;
  return turnOf(last.fen) === 'white' ? chance : 100 - chance;
}

interface Seen {
  /** White's score as the board tells it. */
  readonly cp: number;
  readonly depth: number;
  readonly finished: boolean;
  /** The best move from there. */
  readonly best: string | null;
}

function seenIn(engine: EngineState, fen: string, lines: number): Seen | null {
  // The move did not mate, or it would have been right, so the game is drawn.
  if (isOver(fen)) return { cp: 0, depth: FULL_DEPTH, finished: true, best: null };
  const found = analysisOf(engine, fen, lines) ?? analysisOf(engine, fen);
  if (!found?.lines[0]) return null;
  return { cp: fen === START_FEN ? 0 : found.cp, depth: found.depth, finished: found.finished >= FULL_DEPTH, best: found.lines[0].moves[0] ?? null };
}

/** Whether a move on this board waits to be looked at. */
export const isWeighing = (board: Board): boolean => puzzleOn(board)?.phase === 'weighing';

/**
 * Settles the move on the board as soon as Stockfish knows enough. `waited` is for how long it has been there, and `lines`
 * how many best moves the player wants to see, so that the words say the same number as the board.
 */
export function weigh(board: Board, engine: EngineState, lines: number, waited: number, now: number): Board {
  const puzzle = puzzleOn(board);
  if (puzzle?.phase !== 'weighing') return board;
  if (engine.status === 'failed') return actOnPuzzle(board, { type: 'weighed', chances: null, now });
  if (waited < LEAST_MS) return board;
  const { fen, startFen, other } = puzzle;
  const [after, best, before] = [fen, other!.fen, startFen].map((one) => seenIn(engine, one, lines)) as [Seen | null, Seen | null, Seen | null];
  const enough = (one: Seen | null) => one !== null && (one.finished || (waited >= PATIENT_MS && one.depth >= ENOUGH_DEPTH));
  const late = waited >= LONGEST_MS;
  if (!late && ![after, best, before].every(enough)) return board;
  if (!after || !best) return actOnPuzzle(board, { type: 'weighed', chances: null, now });
  const side = turnOf(other!.fen);
  const of = ({ cp }: Seen) => chanceOf(cp)[side];
  // Without the position before it, the puzzle itself is what the player had.
  const chances: Chances = { before: of(before ?? best), best: of(best), after: of(after) };
  return actOnPuzzle(board, { type: 'weighed', chances, reply: after.best, now });
}
