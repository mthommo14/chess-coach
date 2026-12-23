// What is on the board: the base line, or the trial or demonstration over it, and moving along it. Pure.
import { Chess } from 'chess.js';

import type { MoveBy } from '@/api/types';
import { formatLine } from '@/features/puzzle/moveText';
import { playUci, type PlayedMove } from '@/features/puzzle/puzzleMachine';

import { turnOf, type Line, type Show, type Tab } from './model';

export interface LastMove {
  readonly from: string;
  readonly to: string;
}

export const fenAt = (line: Line): string => (line.cursor === 0 ? line.start : (line.moves[line.cursor - 1]?.fen ?? line.start));

/** "19.Qxd4" or "19...Nf3+": a move with its number, from the position it was played in. */
export const moveName = (fen: string, san: string): string => formatLine(fen, [{ uci: '', san }]);

/** The move at a place in a line, with its number. */
export function nameAt(line: Pick<Line, 'start' | 'moves'>, cursor: number): string | null {
  const move = line.moves[cursor - 1];
  return move ? moveName(cursor === 1 ? line.start : line.moves[cursor - 2]!.fen, move.san) : null;
}

export const showFen = (show: Show): string => (show.at === 0 ? show.start : show.steps[show.at - 1]!.fen);

export const showStep = (show: Show) => (show.at === 0 ? null : show.steps[show.at - 1]!);

export function showName(show: Show, at = show.at): string | null {
  const step = show.steps[at - 1];
  return step ? moveName(at === 1 ? show.start : show.steps[at - 2]!.fen, step.san) : null;
}

const ends = (uci: string): LastMove => ({ from: uci.slice(0, 2), to: uci.slice(2, 4) });

const before = (tab: Tab): PlayedMove | null => tab.line.moves[tab.line.cursor - 1] ?? null;

/** The position on the board. */
export function shownFen(tab: Tab): string {
  if (tab.show) return showFen(tab.show);
  return fenAt(tab.trial?.line ?? tab.line);
}

/** The move that led to the position on the board. */
export function shownMove(tab: Tab): LastMove | null {
  if (tab.show) {
    const step = showStep(tab.show);
    return step ? ends(step.uci) : null;
  }
  const move = tab.trial ? (tab.trial.line.moves[tab.trial.line.cursor - 1] ?? tab.trial.before) : before(tab);
  return move ? ends(move.uci) : null;
}

/** The line the board's own arrows step through. */
export const shownLine = (tab: Tab): Line => tab.trial?.line ?? tab.line;

export function canStep(tab: Tab, delta: number): boolean {
  if (tab.show) return tab.show.at + delta >= 0 && tab.show.at + delta <= tab.show.steps.length;
  const { moves, cursor } = shownLine(tab);
  return cursor + delta >= 0 && cursor + delta <= moves.length;
}

const clamp = (value: number, most: number) => Math.max(0, Math.min(most, value));

/** Goes to a place in the line that is showing. A demonstration stops playing by itself. */
export function go(tab: Tab, to: number): Tab {
  if (tab.show) return { ...tab, show: { ...tab.show, at: clamp(to, tab.show.steps.length), playing: false } };
  if (tab.trial) return { ...tab, trial: { ...tab.trial, line: { ...tab.trial.line, cursor: clamp(to, tab.trial.line.moves.length) } } };
  const cursor = clamp(to, tab.line.moves.length);
  return cursor === tab.line.cursor && tab.retry === null ? tab : { ...tab, line: { ...tab.line, cursor }, retry: null, note: null };
}

export const step = (tab: Tab, delta: number): Tab => go(tab, (tab.show ? tab.show.at : shownLine(tab).cursor) + delta);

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

/** How the line has ended on the board, or null while there is something to play. Repetition needs the whole line. */
export function endingOf(line: Line): Ending | null {
  const chess = new Chess(line.start);
  for (const { uci } of line.moves.slice(0, line.cursor)) {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci.length > 4 ? { promotion: uci[4]! } : {}) });
  }
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  return chess.isDraw() || chess.isThreefoldRepetition() ? 'draw' : null;
}

/** Whether a line's last position is one Stockfish can say something about. */
export const isOver = (fen: string): boolean => new Chess(fen).isGameOver();

export const sideToMove = (tab: Tab) => turnOf(shownFen(tab));
