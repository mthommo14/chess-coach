// What Stockfish says about the board on show: the stored numbers of an analysed game, a line being shown, or what the
// browser's own engine has found so far. Pure, and always about the position on the board.
import type { GameReview, Move } from '@/api/types';
import { playUci } from '@/features/puzzle/puzzleMachine';

import { analysisOf, FULL_DEPTH, STEP_DEPTH, type EngineState, type Look } from '../engine/engine';
import { endingOf, isOver, shownFen, showStep } from '../store/line';
import { turnOf, type Tab } from '../store/model';

const MATED = 10_000;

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
export function storedFor(tab: Tab, review: GameReview | null): { readonly cp: number; readonly line: readonly Move[] } | null {
  const { subject, line, trial, show } = tab;
  if (subject.kind !== 'game' || trial || show || review?.id !== subject.id) return null;
  const move = review.moves[line.cursor - 1];
  if (!move || typeof move.eval_cp !== 'number') return null;
  return { cp: move.eval_cp, line: move.reply_line };
}

/** White's score when the game is over: whoever is to move has been mated, or it is level. */
function finalScore(fen: string): number {
  if (endingOf({ start: fen, moves: [], cursor: 0 }) !== 'checkmate') return 0;
  return turnOf(fen) === 'white' ? -MATED : MATED;
}

export function evaluationOf(tab: Tab, engine: EngineState, review: GameReview | null): Evaluation {
  const fen = shownFen(tab);
  if (isOver(fen)) return { fen, cp: finalScore(fen), lines: [], status: 'over' };
  const found = analysisOf(engine, fen, tab.show ? 1 : tab.lines);
  const lines = (found?.lines ?? []).map((line) => ({ cp: line.cp, moves: named(fen, line.moves) }));
  const status = lines.length > 0 ? 'ready' : engine.status === 'failed' ? 'failed' : 'thinking';

  if (tab.show) {
    // The line being shown is what comes next, whatever else Stockfish would now play.
    const { show } = tab;
    const cp = (show.at === 0 ? show.startCp : showStep(show)!.cp) ?? lines[0]?.cp ?? null;
    const rest = show.steps.slice(show.at).map(({ uci, san }) => ({ uci, san }));
    const shown = rest.length > 0 && cp !== null ? [{ cp, moves: rest }] : lines;
    return { fen, cp, lines: shown, status: cp === null ? status : 'ready' };
  }
  const stored = storedFor(tab, review);
  if (stored && (tab.lines === 1 || lines.length === 0)) {
    const line = stored.line.length > 0 ? [{ cp: stored.cp, moves: stored.line }] : lines.slice(0, 1);
    return { fen, cp: stored.cp, lines: line, status: 'ready' };
  }
  return { fen, cp: lines[0]?.cp ?? null, lines, status };
}

/** The positions the engine has to look at for this board, the one on show first. */
export function looksFor(tab: Tab, review: GameReview | null): Look[] {
  const fen = shownFen(tab);
  if (tab.show) {
    const { show } = tab;
    const ahead = [show.start, ...show.steps.map((step) => step.fen)];
    const known = [show.startCp, ...show.steps.map((step) => step.cp)];
    // The one on the board, then the ones to come, so that each has its score when it is played.
    const order = [...ahead.keys()].slice(show.at);
    return order.filter((index) => known[index] === null && !isOver(ahead[index]!)).map((index) => ({ fen: ahead[index]!, lines: 1, depth: STEP_DEPTH }));
  }
  if (isOver(fen)) return [];
  const stored = storedFor(tab, review);
  if (stored && stored.line.length > 0 && tab.lines === 1) return [];
  return [{ fen, lines: tab.lines, depth: FULL_DEPTH }];
}

