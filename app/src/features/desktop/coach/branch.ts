// What lies over the moves of a board, as a branch of the scoresheet: a line that the coach shows, or moves that are tried.
// Pure.
import { pointOf } from '../store/layers';
import { fenAt } from '../store/line';
import type { Board } from '../store/model';
import type { Branch } from './sheetRows';

export interface Laid extends Branch {
  /** How many of its moves are on the board. */
  readonly at: number;
  /** The one that what the coach shows is about, with more after it. */
  readonly point: number | null;
}

/** The place in the board's own line that a position stands at, looking first where the board is. */
function placeOf(board: Board, fen: string): number | null {
  const { line } = board;
  const same = (cursor: number) => fenAt({ ...line, cursor }) === fen;
  if (same(line.cursor)) return line.cursor;
  const at = Array.from({ length: line.moves.length + 1 }, (_, cursor) => cursor).findLast(same);
  return at ?? null;
}

/**
 * Where the board is in its own line, and where the point is, while the coach shows just those moves, as on a board that was
 * laid for them. They stand there already, so they are no branch. Null for a line that has any other move.
 */
export function placeInOwn(board: Board): { readonly cursor: number; readonly point: number | null } | null {
  const { show, line } = board;
  const from = show ? placeOf(board, show.start) : null;
  if (!show || from === null || !show.steps.every(({ uci }, index) => uci === line.moves[from + index]?.uci)) return null;
  const point = pointOf(show);
  return { cursor: from + show.at, point: point === null ? null : from + point };
}

export function branchOf(board: Board): Laid | null {
  const { show, trial, retry, line } = board;
  // A line that begins somewhere else stands under the move that is on the board.
  if (show) return show.steps.length === 0 || placeInOwn(board) !== null ? null : { from: placeOf(board, show.start) ?? line.cursor, start: show.start, moves: show.steps, at: show.at, point: pointOf(show) };
  if (!trial || trial.line.moves.length === 0) return null;
  return { from: retry === null ? (placeOf(board, trial.line.start) ?? line.cursor) : retry - 1, start: trial.line.start, moves: trial.line.moves, at: trial.line.cursor, point: null };
}
