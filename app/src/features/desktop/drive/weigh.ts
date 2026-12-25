// What a move in a puzzle is worth that is not the answer, as the browser's Stockfish sees it. The puzzle and the position
// before it are looked at while the player thinks, so that only their move is left, and a short look is enough where a
// deeper one would come to the same. Pure.
import { isFinished, playUci, type PuzzleState } from '@/features/puzzle/puzzleMachine';
import { worthOf, type Chances } from '@/features/puzzle/worth';

import { analysisOf, FULL_DEPTH, STEP_DEPTH, type EngineState } from '../engine/engine';
import { chanceOf } from '../format';
import { isOver } from '../store/line';
import { START_FEN, turnOf, type Board } from '../store/model';
import { actOnPuzzle, sessionOf } from '../store/subjects';

/** The move is seen to arrive before anything is said of it. */
const LEAST_MS = 500;
/** So long it waits for the whole look where the short one leaves a doubt. */
const PATIENT_MS = 2500;
/** So far a short look can be off. */
const OFF_BY = 5;
/** After that only the answer counts. */
const LONGEST_MS = 8000;

const puzzleOn = ({ subject, show, trial }: Board): PuzzleState | null => (subject.kind === 'puzzles' && !show && !trial ? (subject.session?.puzzle ?? null) : null);

/** The positions that say what a move in the puzzle on the board is worth, in the order in which they are needed. */
export function toWeigh(board: Board): readonly string[] {
  const puzzle = puzzleOn(board);
  if (!puzzle) return [];
  const { phase, fen, startFen, other } = puzzle;
  if (isUnnumbered(board)) return [fen, other!.fen, startFen];
  if (phase === 'weighing') return [fen, other!.fen, startFen];
  if (puzzle.revealed || isFinished(puzzle)) return [];
  return phase === 'solving' || phase === 'replying' ? [fen, startFen] : [];
}

/**
 * White's chance in a position as the words about the last move in the puzzle say it, whatever Stockfish comes to later or on
 * another device. Null where they say nothing of it, or not yet, or that it is mate, which the board says in its own words.
 */
export function toldOf(board: Board, fen: string): number | null {
  const puzzle = sessionOf(board)?.puzzle;
  const last = puzzle?.other ?? puzzle?.wrongMoves.at(-1);
  if (!last?.chances || last.chances.rough) return null;
  const { before, best, after } = last.chances;
  const chance = fen === last.fen ? best : fen === puzzle!.startFen ? before : fen === playUci(last.fen, last.uci)?.fen ? after : null;
  if (chance === null || chance === 100 || chance === 0) return null;
  return turnOf(last.fen) === 'white' ? chance : 100 - chance;
}

interface Seen {
  /** White's score as the board tells it. */
  readonly cp: number;
  /** How deep it was looked at, or for how deep a look its time was over. */
  readonly depth: number;
  /** Stockfish is done with it, so that number stays. */
  readonly final: boolean;
  /** The best move from there. */
  readonly best: string | null;
}

function seenIn(engine: EngineState, fen: string, lines: number): Seen | null {
  // The move did not mate, or it would have been right, so the game is drawn.
  if (isOver(fen)) return { cp: 0, depth: FULL_DEPTH, final: true, best: null };
  const found = analysisOf(engine, fen, lines) ?? analysisOf(engine, fen);
  if (!found?.lines[0]) return null;
  return { cp: fen === START_FEN ? 0 : found.cp, depth: Math.max(found.depth, found.finished), final: found.finished >= FULL_DEPTH, best: found.lines[0].moves[0] ?? null };
}

/** What is seen so far of the move on the board, of the position it was made in, and of the one before the other side's last move. */
function seenOf({ fen, startFen, other }: PuzzleState, engine: EngineState, lines: number) {
  const [after, best, before] = [fen, other!.fen, startFen].map((one) => seenIn(engine, one, lines)) as [Seen | null, Seen | null, Seen | null];
  if (!after || !best) return null;
  const all = [after, best, before];
  const of = ({ cp }: Seen) => chanceOf(cp)[turnOf(other!.fen)];
  return {
    // Without the position before it, the puzzle itself is what the player had.
    chances: { before: of(before ?? best), best: of(best), after: of(after) } satisfies Chances,
    reply: after.best,
    looked: (depth: number) => all.every((one) => one !== null && one.depth >= depth),
    final: all.every((one) => one?.final),
  };
}

/** Whether a deeper look would come to the same. That a move is as good as the answer is never said on a short one. */
function isClear(chances: Chances, puzzle: PuzzleState['puzzle']): boolean {
  const { after } = chances;
  const worth = worthOf(chances, puzzle);
  const others = after === 0 || after === 100 ? [] : [after - OFF_BY, after + OFF_BY].map((one) => Math.min(99, Math.max(1, one)));
  return worth !== 'right' && others.every((one) => worthOf({ ...chances, after: one }, puzzle) === worth);
}

/** Whether a move on this board waits to be looked at. */
export const isWeighing = (board: Board): boolean => puzzleOn(board)?.phase === 'weighing';

/** Whether a good move on this board was settled on a short look, and has no numbers yet. */
export function isUnnumbered(board: Board): boolean {
  const puzzle = puzzleOn(board);
  return puzzle?.phase === 'choosing' && puzzle.other?.chances?.rough === true;
}

/**
 * Settles the move on the board as soon as Stockfish knows enough. `waited` is for how long it has been there, and `lines`
 * how many best moves the player wants to see, so that the words say the same number as the board. A short look is a few
 * percent off now and then, which matters where the player keeps the move: that one is told its numbers later.
 */
export function weigh(board: Board, engine: EngineState, lines: number, waited: number, now: number): Board {
  const puzzle = puzzleOn(board);
  if (puzzle?.phase !== 'weighing') return board;
  if (engine.status === 'failed') return actOnPuzzle(board, { type: 'weighed', chances: null, now });
  if (waited < LEAST_MS) return board;
  const seen = seenOf(puzzle, engine, lines);
  if (waited < LONGEST_MS && !seen?.looked(STEP_DEPTH)) return board;
  if (!seen) return actOnPuzzle(board, { type: 'weighed', chances: null, now });
  const { chances, reply, final } = seen;
  if (waited < PATIENT_MS && !seen.looked(FULL_DEPTH) && !isClear(chances, puzzle.puzzle)) return board;
  const rough = !final && worthOf(chances, puzzle.puzzle) !== 'bad';
  return actOnPuzzle(board, { type: 'weighed', chances: rough ? { ...chances, rough } : chances, reply, now });
}

/** Gives a good move its numbers once Stockfish has looked at all of it in full. */
export function giveNumbers(board: Board, engine: EngineState, lines: number): Board {
  const seen = isUnnumbered(board) ? seenOf(puzzleOn(board)!, engine, lines) : null;
  return seen?.final ? actOnPuzzle(board, { type: 'numbered', chances: seen.chances }) : board;
}
