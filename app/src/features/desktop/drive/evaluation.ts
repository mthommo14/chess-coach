// What Stockfish says about the board on show: the stored numbers of an analysed game, a line being shown, or what the
// browser's own engine has found so far. Pure, and always about the position on the board.
import type { GameReview, Move } from '@/api/types';
import { playUci } from '@/features/puzzle/puzzleMachine';

import { analysisOf, FULL_DEPTH, STEP_DEPTH, type EngineState, type Look } from '../engine/engine';
import { endingOf, isOver, shownFen, showStep } from '../store/line';
import { turnOf, type Board } from '../store/model';
import { isMyAiGame } from '../store/subjects';

const MATED = 10_000;
/** Enough for a line that is 36 high. */
const COURSE_DEPTH = 12;

export interface EvaluatedLine {
  /** White's evaluation. */
  readonly cp: number;
  readonly moves: readonly Move[];
}

export interface Evaluation {
  readonly fen: string;
  /** White's evaluation; null until there is one. */
  readonly cp: number | null;
  /** The best lines from here, the best first. */
  readonly lines: readonly EvaluatedLine[];
  /** How many moves deep Stockfish looked for them; null where nobody looked again. */
  readonly depth: number | null;
  readonly status: 'thinking' | 'ready' | 'failed' | 'over';
}

/** How much of a line is ever read on screen. */
const READ = 8;

function named(fen: string, ucis: readonly string[]): Move[] {
  const out: Move[] = [];
  let at = fen;
  for (const uci of ucis.slice(0, READ)) {
    const after = playUci(at, uci);
    if (!after) break;
    out.push({ uci, san: after.san });
    at = after.fen;
  }
  return out;
}

/** The numbers kept with an analysed game for the position on the board. */
export function storedFor(board: Board, review: GameReview | null): { readonly cp: number; readonly line: readonly Move[] } | null {
  const { subject, line, trial, show } = board;
  if (subject.kind !== 'game' || trial || show || review?.id !== subject.id) return null;
  // Before it is analysed, not every move was searched deeply enough for that.
  const move = review.analysed ? review.moves[line.cursor - 1] : undefined;
  if (!move || typeof move.eval_cp !== 'number') return null;
  return { cp: move.eval_cp, line: move.reply_line };
}

/** White's score when the game is over: whoever is to move has been mated, or it is level. */
function finalScore(fen: string): number {
  if (endingOf({ start: fen, moves: [], cursor: 0 }) !== 'checkmate') return 0;
  return turnOf(fen) === 'white' ? -MATED : MATED;
}

export function evaluationOf(board: Board, engine: EngineState, review: GameReview | null, lines: number): Evaluation {
  const fen = shownFen(board);
  if (isOver(fen)) return { fen, cp: finalScore(fen), lines: [], depth: null, status: 'over' };
  const found = analysisOf(engine, fen, board.show ? 1 : lines);
  const best = (found?.lines ?? []).map((line) => ({ cp: line.cp, moves: named(fen, line.moves) }));
  const depth = best.length > 0 ? found!.depth : null;
  const status = best.length > 0 ? 'ready' : engine.status === 'failed' ? 'failed' : 'thinking';

  if (board.show) {
    // The line being shown is what comes next, whatever else Stockfish would now play.
    const { show } = board;
    const known = show.at === 0 ? show.startCp : showStep(show)!.cp;
    const cp = known ?? best[0]?.cp ?? null;
    const rest = show.steps.slice(show.at).map(({ uci, san }) => ({ uci, san }));
    const shown = rest.length > 0 && cp !== null ? [{ cp, moves: rest }] : best;
    return { fen, cp, lines: shown, depth: known === null ? depth : null, status: cp === null ? status : 'ready' };
  }
  const stored = storedFor(board, review);
  if (stored && (lines === 1 || best.length === 0)) {
    const line = stored.line.length > 0 ? [{ cp: stored.cp, moves: stored.line }] : best.slice(0, 1);
    return { fen, cp: stored.cp, lines: line, depth: review!.depth, status: 'ready' };
  }
  return { fen, cp: best[0]?.cp ?? null, lines: best, depth, status };
}

/** Longer games keep the end of their graph empty until the server has gone through them: the engine remembers no more. */
const COURSE = 240;

/** A game between AIs that is still going on gets its graph from the engine here, from the start on, when it has nothing else to do. */
function coursePositions(board: Board): Look[] {
  const { subject, line, trial } = board;
  if (subject.kind !== 'ai' || subject.status === null || subject.status === 'done' || trial || isMyAiGame(board)) return [];
  return line.moves.slice(0, COURSE).filter((move) => !isOver(move.fen)).map((move) => ({ fen: move.fen, lines: 1, depth: COURSE_DEPTH }));
}

/** The positions the engine has to look at for this board, the one on show first. */
export function looksFor(board: Board, review: GameReview | null, lines: number): Look[] {
  const fen = shownFen(board);
  if (board.show) {
    const { show } = board;
    const ahead = [show.start, ...show.steps.map((step) => step.fen)];
    const known = [show.startCp, ...show.steps.map((step) => step.cp)];
    // The one on the board, then the ones to come, so that each has its score when it is played.
    const order = [...ahead.keys()].slice(show.at);
    return order.filter((index) => known[index] === null && !isOver(ahead[index]!)).map((index) => ({ fen: ahead[index]!, lines: 1, depth: STEP_DEPTH }));
  }
  const behind = coursePositions(board);
  if (isOver(fen)) return behind;
  const stored = storedFor(board, review);
  if (stored && stored.line.length > 0 && lines === 1) return [];
  return [{ fen, lines, depth: FULL_DEPTH }, ...behind];
}

