// What Stockfish says about the board on show: the stored numbers of an analysed game, a line being shown, or what the
// browser's own engine has found so far. Pure, and always about the position on the board.
import type { GameReview, Move } from '@/api/types';
import { playUci } from '@/features/puzzle/puzzleMachine';

import type { Appearance } from '../appearance';
import { analysisOf, FULL_DEPTH, REMEMBERED, scoreAt, STEP_DEPTH, type EngineState, type Look } from '../engine/engine';
import { chanceOf, scoreFor } from '../format';
import { endingOf, isOver, shownFen, showStep } from '../store/line';
import { START_FEN, turnOf, type Board } from '../store/model';
import { isAgainst, isGame, isTwo, playEnding } from '../store/play';
import { isLoading } from '../store/status';
import { isWeighing, toldOf, toWeigh } from './weigh';

const MATED = 10_000;
/** Enough for a line that is 36 high. */
const COURSE_DEPTH = 12;

interface EvaluatedLine {
  /** White's evaluation. */
  readonly cp: number;
  readonly moves: readonly Move[];
}

export interface Evaluation {
  readonly fen: string;
  /** White's evaluation; null until there is one. A game begins level, whatever the first move is worth. */
  readonly cp: number | null;
  /** The best lines from here, the best first. */
  readonly lines: readonly EvaluatedLine[];
  /** How many moves deep Stockfish looked for them; null where nobody looked again. */
  readonly depth: number | null;
  /** `none` while the board waits for what it is for. */
  readonly status: 'none' | 'thinking' | 'ready' | 'failed' | 'over';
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

/** The numbers kept with an analysed game for the position on the board, also where a try begins at one of the game's or comes back to one. */
function storedFor(board: Board, review: GameReview | null): { readonly cp: number; readonly line: readonly Move[] } | null {
  const { subject, line, trial, show } = board;
  if (subject.kind !== 'game' || show || review?.id !== subject.id) return null;
  const at = trial ? line.moves.findIndex(({ fen }) => fen === shownFen(board)) : line.cursor - 1;
  // Before it is analysed, not every move was searched deeply enough for that.
  const move = review.analysed ? review.moves[at] : undefined;
  if (!move || typeof move.eval_cp !== 'number') return null;
  return { cp: move.eval_cp, line: move.reply_line };
}

/** White's score when the game is over: whoever is to move has been mated, or it is level. */
function finalScore(fen: string): number {
  if (endingOf({ start: fen, moves: [], cursor: 0 }) !== 'checkmate') return 0;
  return turnOf(fen) === 'white' ? -MATED : MATED;
}

/** The board has no position yet: what it is for is still to come. */
const isEmpty = (board: Board): boolean => isLoading(board) && !board.show && !board.trial;

export function evaluationOf(board: Board, engine: EngineState, review: GameReview | null, lines: number): Evaluation {
  const fen = shownFen(board);
  if (isEmpty(board)) return { fen, cp: null, lines: [], depth: null, status: 'none' };
  if (isOver(fen)) return { fen, cp: finalScore(fen), lines: [], depth: null, status: 'over' };
  const now = scoreOf(board, fen, engine, review, lines);
  if (fen === START_FEN) return { ...now, cp: 0 };
  const told = toldOf(board, fen);
  if (told === null || (now.cp !== null && chanceOf(now.cp).white === told)) return now;
  const cp = scoreFor(told);
  return { ...now, cp, lines: now.lines.map((line, at) => (at === 0 ? { ...line, cp } : line)), status: 'ready' };
}

function scoreOf(board: Board, fen: string, engine: EngineState, review: GameReview | null, lines: number): Evaluation {
  // While it looks for more lines than before, the one it had is there.
  const found = analysisOf(engine, fen, board.show ? 1 : lines) ?? analysisOf(engine, fen);
  const best = (found?.lines ?? []).map((line, at) => ({ cp: at === 0 ? found!.cp : line.cp, moves: named(fen, line.moves) }));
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
  line.moves.map(({ fen }) => scoreAt(engine, fen, lines) ?? (isOver(fen) ? finalScore(fen) : null));

/** White's score where the game began, when that is a position from the middle of one. */
export const startScore = ({ line }: Board, engine: EngineState, lines: number): number | null => (line.start === START_FEN ? null : scoreAt(engine, line.start, lines));

/** What has no numbers from the server gets its graph from the engine here, from the start on: a game between AIs that goes on, and one that was just played. */
function coursePositions(board: Board, most: number): Look[] {
  const { subject, line, trial } = board;
  const live = subject.kind === 'ai' && subject.status !== null && subject.status !== 'done';
  if (trial || !(live || wasPlayed(board))) return [];
  // A game that began in the middle of one is weighed from its first move on.
  const fens = [...(live || line.start === START_FEN ? [] : [line.start]), ...line.moves.map(({ fen }) => fen)];
  return fens.slice(0, most).filter((fen) => !isOver(fen)).map((fen) => ({ fen, lines: 1, depth: COURSE_DEPTH }));
}

/** A board on the table, with its review when it has one. */
export interface OnTable {
  readonly board: Board;
  readonly review: GameReview | null;
}

interface Wanted {
  /** The position on the board, or nothing when there is nothing to find out about it. While a move is weighed it is what settles that. */
  readonly here: readonly Look[];
  /** What is around it, in the order in which it is looked at. */
  readonly around: readonly Look[];
  /** At the end of a game the question is how it went, and only after that what could be played there. */
  readonly ended?: boolean;
}

/** What the player wants of Stockfish. While they have it turned off, it still warns of a piece that a game would lose. */
type Wish = Pick<Appearance, 'engine' | 'lines'>;

function wantedOn({ board, review }: OnTable, { engine, lines }: Wish, most: number): Wanted {
  const fen = shownFen(board);
  const { line } = board;
  if (board.show) {
    if (!engine) return { here: [], around: [] };
    const { show } = board;
    const ahead = [show.start, ...show.steps.map((step) => step.fen)];
    const known = [show.startCp, ...show.steps.map((step) => step.cp)];
    // The one on the board, then the ones to come, so that each has its score when it is played.
    const order = [...ahead.keys()].slice(show.at);
    const looks = order.filter((index) => known[index] === null && !isOver(ahead[index]!)).map((index) => ({ fen: ahead[index]!, lines: 1, depth: STEP_DEPTH }));
    return { here: looks.slice(0, 1), around: looks.slice(1) };
  }
  // Of these there is a short look at each first, and the position on the board is one of them.
  const weighed = toWeigh(board);
  const [short, full] = [STEP_DEPTH, FULL_DEPTH].map((depth) => weighed.map((one) => ({ fen: one, lines, depth }))) as [Look[], Look[]];
  const around = [...coursePositions(board, most), ...short, ...full];
  const looks = !isOver(fen) && !isEmpty(board) && (engine || (isGame(board) && isAgainst(board)));
  // The player can step back while their move is weighed. A long look at what they came to would keep the verdict waiting.
  if (isWeighing(board)) return { here: short, around: looks && !weighed.includes(fen) ? [{ fen, lines, depth: FULL_DEPTH }, ...full] : full };
  if (!looks) return { here: [], around };
  const stored = storedFor(board, review);
  if (stored && stored.line.length > 0 && lines === 1) return { here: [], around: [] };
  return { here: [{ fen, lines, depth: weighed.includes(fen) ? STEP_DEPTH : FULL_DEPTH }], around, ended: wasPlayed(board) && line.cursor === line.moves.length };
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
export function looksFor(table: readonly OnTable[], wish: Wish, most = ASKED): Look[] {
  const wanted = table.map((one) => wantedOn(one, wish, most));
  const places = dealt(wanted.map(({ here, around }) => here.length + around.length), most);
  const looks = wanted.map(({ here, around, ended }, at) => {
    const first = here.slice(0, places[at]);
    const rest = around.slice(0, places[at]! - first.length);
    const [all, before] = ended ? [[...rest, ...first], 1] : [[...first, ...rest], Math.max(1, first.length)];
    return { before: all.slice(0, before), after: all.slice(before) };
  });
  return [...looks.flatMap(({ before }) => before), ...looks.flatMap(({ after }) => after)];
}
