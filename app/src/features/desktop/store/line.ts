// What is on the board: the base line, or the trial or demonstration over it, and moving along it. Pure.
import { Chess } from 'chess.js';

import type { MoveBy } from '@/api/types';
import { formatLine } from '@/features/puzzle/moveText';
import { playUci, type PlayedMove } from '@/features/puzzle/puzzleMachine';

import type { Board, Line, Show } from './model';

export interface LastMove {
  readonly from: string;
  readonly to: string;
}

export const fenAt = (line: Line): string => (line.cursor === 0 ? line.start : (line.moves[line.cursor - 1]?.fen ?? line.start));

/** The position after the last move, also while an earlier one is looked back at. */
export const endFen = ({ start, moves }: Pick<Line, 'start' | 'moves'>): string => moves.at(-1)?.fen ?? start;

/** "19.Qxd4" or "19...Nf3+": a move with its number, from the position it was played in. */
export const moveName = (fen: string, san: string): string => formatLine(fen, [{ uci: '', san }]);

/** After how many moves of the line this position stands, or -1. */
export const placeIn = ({ start, moves }: Pick<Line, 'start' | 'moves'>, fen: string): number => (start === fen ? 0 : moves.findIndex((move) => move.fen === fen) + 1 || -1);

/** The move at a place in a line, with its number. */
export function nameAt(line: { readonly start: string; readonly moves: readonly Pick<PlayedMove, 'san' | 'fen'>[] }, cursor: number): string | null {
  const move = line.moves[cursor - 1];
  return move ? moveName(cursor === 1 ? line.start : line.moves[cursor - 2]!.fen, move.san) : null;
}

const showFen = (show: Show): string => (show.at === 0 ? show.start : show.steps[show.at - 1]!.fen);

export const showStep = (show: Show) => (show.at === 0 ? null : show.steps[show.at - 1]!);

export function showName(show: Show, at = show.at): string | null {
  const step = show.steps[at - 1];
  return step ? moveName(at === 1 ? show.start : show.steps[at - 2]!.fen, step.san) : null;
}

/** The two squares of a move. */
export const ends = (uci: string): LastMove => ({ from: uci.slice(0, 2), to: uci.slice(2, 4) });

const before = (board: Board): PlayedMove | null => board.line.moves[board.line.cursor - 1] ?? null;

/** The position on the board. */
export function shownFen(board: Board): string {
  if (board.show) return showFen(board.show);
  return fenAt(board.trial?.line ?? board.line);
}

/** A position in which a pawn can be taken in passing says itself which move came last. */
function pushed(fen: string): LastMove | null {
  const [, file, rank] = /^([a-h])([36])$/.exec(fen.split(' ')[3] ?? '') ?? [];
  if (!file) return null;
  return rank === '3' ? { from: `${file}2`, to: `${file}4` } : { from: `${file}7`, to: `${file}5` };
}

/** The move that led to the position on the board. */
export function shownMove(board: Board): LastMove | null {
  if (board.show) {
    const step = showStep(board.show);
    return step ? ends(step.uci) : pushed(board.show.start);
  }
  const move = board.trial ? (board.trial.line.moves[board.trial.line.cursor - 1] ?? board.trial.before) : before(board);
  if (move) return ends(move.uci);
  return (board.line.cursor === 0 ? ledTo(board) : null) ?? pushed(shownFen(board));
}

/** The move that led to the first position on the board, where it is not one of the board's own: before a puzzle that waits, and before a game that goes on from one. */
function ledTo({ subject, line }: Board): LastMove | null {
  if (subject.kind === 'puzzles') return subject.waits?.last ?? null;
  const from = subject.kind === 'play' ? subject.after : null;
  const move = (from?.session ?? from?.resume)?.puzzle?.played.findLast(({ fen }) => fen === line.start);
  return move ? ends(move.uci) : null;
}

/** The line the board's own arrows step through. */
export const shownLine = (board: Board): Line => board.trial?.line ?? board.line;

export function canStep(board: Board, delta: number): boolean {
  if (board.show) return board.show.at + delta >= 0 && board.show.at + delta <= board.show.steps.length;
  const { moves, cursor } = shownLine(board);
  return cursor + delta >= 0 && cursor + delta <= moves.length;
}

const clamp = (value: number, most: number) => Math.max(0, Math.min(most, value));

/** A moment of the game that has been on the board is no longer one to look at. */
function seen(board: Board): Board {
  const { subject, line } = board;
  if (subject.kind !== 'game' || !subject.toSee?.includes(line.cursor)) return board;
  return { ...board, subject: { ...subject, toSee: subject.toSee.filter((ply) => ply !== line.cursor) } };
}

/** The player leads now, so a lesson or a game that was playing by itself waits. */
export function hold(board: Board): Board {
  if (board.subject.kind === 'walk' && board.subject.going) return { ...board, subject: { ...board.subject, going: false } };
  return board.runs ? { ...board, runs: false } : board;
}

/** Goes to a place in the line that is showing. A demonstration or a lesson stops playing by itself. */
export function go(board: Board, to: number): Board {
  if (board.show) return { ...board, show: { ...board.show, at: clamp(to, board.show.steps.length), playing: false } };
  if (board.trial) return { ...board, trial: { ...board.trial, line: { ...board.trial.line, cursor: clamp(to, board.trial.line.moves.length) } } };
  const cursor = clamp(to, board.line.moves.length);
  return cursor === board.line.cursor && board.retry === null ? hold(board) : seen(hold({ ...board, line: { ...board.line, cursor }, retry: null }));
}

export const step = (board: Board, delta: number): Board => go(board, (board.show ? board.show.at : shownLine(board).cursor) + delta);

/** Plays the line on by itself from the move on the board, or from the start when it is at its end. */
export function run(board: Board): Board {
  const { moves, cursor } = board.line;
  if (board.trial || board.show || moves.length === 0) return board;
  return { ...board, runs: true, retry: null, line: { ...board.line, cursor: cursor === moves.length ? 0 : cursor } };
}

/** Its next move. The last one ends it. */
export function runOn(board: Board): Board {
  if (!board.runs) return board;
  const cursor = Math.min(board.line.moves.length, board.line.cursor + 1);
  return seen({ ...board, line: { ...board.line, cursor }, runs: cursor < board.line.moves.length });
}

/** Adds a move after the position on the board, in place of whatever came after it. Null when it is not legal. */
export function extend(line: Line, uci: string, by: MoveBy): Line | null {
  const next = line.moves[line.cursor];
  if (next && next.uci === uci) return { ...line, cursor: line.cursor + 1 };
  const after = playUci(fenAt(line), uci);
  if (!after) return null;
  const moves = [...line.moves.slice(0, line.cursor), { uci, san: after.san, by, fen: after.fen, note: null }];
  return { ...line, moves, cursor: moves.length };
}

/** Moves from a position, as far as they are legal. */
export function lineFrom(start: string, moves: readonly { readonly uci: string; readonly san?: string }[], by: MoveBy | ((index: number) => MoveBy)): Line {
  const out: PlayedMove[] = [];
  let fen = start;
  for (const [index, move] of moves.entries()) {
    const after = playUci(fen, move.uci);
    if (!after) break;
    out.push({ uci: move.uci, san: move.san ?? after.san, by: typeof by === 'function' ? by(index) : by, fen: after.fen, note: null });
    fen = after.fen;
  }
  return { start, moves: out, cursor: 0 };
}

export type Ending = 'checkmate' | 'stalemate' | 'draw';

/** Going through a whole game takes some milliseconds, and it is asked for with every step in it. Lines never change, so it is done once. */
const endings = new WeakMap<Line['moves'], { readonly start: string; readonly ending: Ending | null }>();

/** How the line has ended on the board, or null while there is something to play. Repetition needs the whole line. */
export function endingOf(line: Line): Ending | null {
  if (line.cursor < line.moves.length) return endOf(line);
  const known = endings.get(line.moves);
  if (known?.start === line.start) return known.ending;
  const ending = endOf(line);
  endings.set(line.moves, { start: line.start, ending });
  return ending;
}

/** The line played up to its cursor, which is what repetition and fifty quiet moves are counted from. */
function playedOut(line: Line): Chess {
  const chess = new Chess(line.start);
  for (const { uci } of line.moves.slice(0, line.cursor)) {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci.length > 4 ? { promotion: uci[4]! } : {}) });
  }
  return chess;
}

/** Why the last position of a line is a draw, when somebody still has a move there. */
export function drawnBy(line: Line): 'material' | 'repetition' | 'fifty' | null {
  const chess = playedOut({ ...line, cursor: line.moves.length });
  return chess.isInsufficientMaterial() ? 'material' : chess.isThreefoldRepetition() ? 'repetition' : chess.isDrawByFiftyMoves() ? 'fifty' : null;
}

function endOf(line: Line): Ending | null {
  const chess = playedOut(line);
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  return chess.isDraw() || chess.isThreefoldRepetition() ? 'draw' : null;
}

/** Whether a line's last position is one Stockfish can say something about. */
export const isOver = (fen: string): boolean => new Chess(fen).isGameOver();
