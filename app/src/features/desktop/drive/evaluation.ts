// What Stockfish says about the board on show: the stored numbers of an analysed game, a line being shown, or what the
// browser's own engine has found so far. Pure, and always about the position on the board.
import type { GameReview, Move } from '@/api/types';
import { playUci } from '@/features/puzzle/puzzleMachine';

import { analysisOf, FULL_DEPTH, REMEMBERED, STEP_DEPTH, type EngineState, type Look } from '../engine/engine';
import { endingOf, isOver, shownFen, showStep } from '../store/line';
import { turnOf, type Board } from '../store/model';
import { isAgainst, isTwo, playEnding } from '../store/play';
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
function storedFor(board: Board, review: GameReview | null): { readonly cp: number; readonly line: readonly Move[] } | null {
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

/**
 * So many positions the boards on the table ask for between them. The rest of what the engine remembers is for the boards
 * that were there before. Games too long for that keep the end of their graph empty until the server has gone through them.
 */
const ASKED = Math.ceil(REMEMBERED * 0.8);

/** A game that has ended on this board, against Stockfish or between two people. */
export const wasPlayed = (board: Board): boolean => (isAgainst(board) || isTwo(board)) && board.line.moves.length > 0 && playEnding(board) !== null;

/** White's score after every move, as far as the engine here has come. The end of a game needs none. */
export const scoresOf = ({ line }: Board, engine: EngineState, lines: number): (number | null)[] =>
  line.moves.map(({ fen }) => (analysisOf(engine, fen, lines) ?? analysisOf(engine, fen))?.lines[0]?.cp ?? (isOver(fen) ? finalScore(fen) : null));

/** What has no numbers from the server gets its graph from the engine here, from the start on: a game between AIs that goes on, and one that was just played. */
function coursePositions(board: Board, most: number): Look[] {
  const { subject, line, trial } = board;
  const live = subject.kind === 'ai' && subject.status !== null && subject.status !== 'done' && !isMyAiGame(board);
  if (trial || !(live || wasPlayed(board))) return [];
  return line.moves.slice(0, most).filter((move) => !isOver(move.fen)).map((move) => ({ fen: move.fen, lines: 1, depth: COURSE_DEPTH }));
}

/** A board on the table, with its review when it has one. */
export interface OnTable {
  readonly board: Board;
  readonly review: GameReview | null;
}

interface Wanted {
  /** The position on the board, or nothing when there is nothing to find out about it. */
  readonly here: readonly Look[];
  /** What is around it, in the order in which it is looked at. */
  readonly around: readonly Look[];
  /** At the end of a game the question is how it went, and only after that what could be played there. */
  readonly ended?: boolean;
}

function wantedOn({ board, review }: OnTable, lines: number, most: number): Wanted {
  const fen = shownFen(board);
  const { line } = board;
  if (board.show) {
    const { show } = board;
    const ahead = [show.start, ...show.steps.map((step) => step.fen)];
    const known = [show.startCp, ...show.steps.map((step) => step.cp)];
    // The one on the board, then the ones to come, so that each has its score when it is played.
    const order = [...ahead.keys()].slice(show.at);
    const looks = order.filter((index) => known[index] === null && !isOver(ahead[index]!)).map((index) => ({ fen: ahead[index]!, lines: 1, depth: STEP_DEPTH }));
    return { here: looks.slice(0, 1), around: looks.slice(1) };
  }
  const around = coursePositions(board, most);
  if (isOver(fen)) return { here: [], around };
  const stored = storedFor(board, review);
  if (stored && stored.line.length > 0 && lines === 1) return { here: [], around: [] };
  return { here: [{ fen, lines, depth: FULL_DEPTH }], around, ended: wasPlayed(board) && line.cursor === line.moves.length };
}

/** Deals out so many places, one to each in turn for as long as they want one, so that what one does not need is for the others. */
function dealt(wanted: readonly number[], places: number): readonly number[] {
  const got = wanted.map(() => 0);
  for (let left = places, round = 0; left > 0 && wanted.some((many) => many > round); round += 1) {
    for (const [who, many] of wanted.entries()) {
      if (left === 0 || many <= round) continue;
      got[who]! += 1;
      left -= 1;
    }
  }
  return got;
}

/**
 * The positions the engine has to look at for the boards on the table, the one that is meant first, and `most` of them at
 * the most. The position on each board has its place before anything around it gets one.
 */
export function looksFor(table: readonly OnTable[], lines: number, most = ASKED): Look[] {
  const wanted = table.map((one) => wantedOn(one, lines, most));
  const places = dealt(wanted.map(({ here, around }) => here.length + around.length), most);
  const looks = wanted.map(({ here, around, ended }, at) => {
    const first = here.slice(0, places[at]);
    const rest = around.slice(0, places[at]! - first.length);
    return ended ? [...rest, ...first] : [...first, ...rest];
  });
  return [...looks.flatMap((of) => of.slice(0, 1)), ...looks.flatMap((of) => of.slice(1))];
}
