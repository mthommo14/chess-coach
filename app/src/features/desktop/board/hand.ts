// What a hand may do on the board: which pieces it can pick up, where they can go, moves lined up while the other side
// is thinking, and what the player draws. Pure.
import type { ArrowTone, BoardArrow, Color } from '@/api/types';
import { cellToSquare, squareToCell } from '@/features/board/geometry';
import { isPromotionMove, legalDestinations, placementFromFen } from '@/features/board/pieces';

import { turnOf } from '../store/model';

export type Destinations = ReadonlyMap<string, readonly string[]>;

/** Half moves since the start, as far as a FEN tells: enough to say which of two positions comes later. */
const plyOf = (fen: string) => 2 * Number(fen.split(' ')[5]) + (turnOf(fen) === 'black' ? 1 : 0);

/** Whether `fen` is the position one half move after `before`. */
export const isNext = (before: string, fen: string): boolean => plyOf(fen) === plyOf(before) + 1;

/** Every square of `side`'s pieces, also those that cannot move: one that is stuck can be lifted, and goes back. */
export const ownSquares = (fen: string, side: Color): ReadonlySet<string> =>
  new Set(placementFromFen(fen).flatMap(({ code, square }) => (code[0] === side[0] ? [square] : [])));

/** Where `side`'s one piece beside the king stands, as in a lesson about it: the keyboard begins there and not in an empty corner. */
export function lonePiece(fen: string, side: Color): string | null {
  const [one, ...more] = placementFromFen(fen).filter(({ code }) => code[0] === side[0] && code[1] !== 'K');
  return one && more.length === 0 ? one.square : null;
}

/**
 * Where `side`'s pieces might go after the other side's move. Nobody knows yet what will stand where, so only the way a
 * piece moves counts. Whether the move is legal is asked once the position is there.
 */
export function aheadDestinations(fen: string, side: Color): Destinations {
  const out = new Map<string, string[]>();
  const rights = fen.split(' ')[2] ?? '-';
  for (const { code, square } of placementFromFen(fen)) {
    if (code[0] !== side[0]) continue;
    // Seen from the mover's own side, so that a pawn goes to smaller rows.
    const from = squareToCell(square, side);
    const reaches = (col: number, row: number): boolean => {
      const [dx, dy] = [Math.abs(col - from.col), Math.abs(row - from.row)];
      const straight = dx === 0 || dy === 0;
      switch (code[1]) {
        case 'P':
          return (dx <= 1 && row === from.row - 1) || (dx === 0 && from.row === 6 && row === 4);
        case 'N':
          return dx * dy === 2;
        case 'B':
          return dx === dy;
        case 'R':
          return straight;
        case 'Q':
          return straight || dx === dy;
        default: {
          if (dx <= 1 && dy <= 1) return true;
          const file = cellToSquare(col, row, side)![0];
          const wing = file === 'g' ? 'K' : file === 'c' ? 'Q' : null;
          return dy === 0 && square[0] === 'e' && wing !== null && rights.includes(side === 'white' ? wing : wing.toLowerCase());
        }
      }
    };
    const squares: string[] = [];
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) if ((col !== from.col || row !== from.row) && reaches(col, row)) squares.push(cellToSquare(col, row, side)!);
    }
    out.set(square, squares);
  }
  return out;
}

let known: { readonly fen: string; readonly early: Color | null; readonly reach: Destinations } | null = null;

/**
 * Where the pieces can go: the side to move, or `early`, which lines its move up. To find every legal move takes longer
 * than all the rest of drawing a position, so it is asked for when a piece is in the hand, and the last answer is kept.
 */
export function reachOf(fen: string, early: Color | null): Destinations {
  if (known?.fen !== fen || known.early !== early) known = { fen, early, reach: early ? aheadDestinations(fen, early) : legalDestinations(fen) };
  return known.reach;
}

/** The square a move really goes to: a king put on its own rook castles, as many players are used to. */
export function aimedAt(fen: string, legal: Destinations, from: string, to: string): string | null {
  const squares = legal.get(from) ?? [];
  if (squares.includes(to)) return to;
  const on = (square: string) => placementFromFen(fen).find((piece) => piece.square === square)?.code;
  const king = on(from);
  if (king?.[1] !== 'K' || on(to) !== `${king[0]}R` || from[0] !== 'e' || from[1] !== to[1]) return null;
  const castled = `${to[0]! > from[0] ? 'g' : 'c'}${from[1]}`;
  return squares.includes(castled) ? castled : null;
}

/** A move lined up while the other side is to move. */
export interface Ahead {
  /** The position it was made on. */
  readonly fen: string;
  readonly from: string;
  readonly to: string;
}

/** What becomes of a move lined up, now that `fen` is on the board: the move to play, `wait`, or `drop`. */
export function aheadNow(ahead: Ahead, fen: string): 'wait' | 'drop' | { readonly uci: string } {
  if (ahead.fen === fen) return 'wait';
  if (!isNext(ahead.fen, fen)) return 'drop';
  const to = aimedAt(fen, legalDestinations(fen), ahead.from, ahead.to);
  if (!to) return 'drop';
  return { uci: `${ahead.from}${to}${isPromotionMove(fen, ahead.from, to) ? 'q' : ''}` };
}

// ---------- drawing ----------

/** An arrow, or a marked square when it ends where it began. */
export type Stroke = BoardArrow;

/** What the player drew, and on which position: it says nothing about any other. */
export interface Drawing {
  readonly fen: string;
  readonly strokes: readonly Stroke[];
}

/** Shift draws in green, and Ctrl or Alt in red. */
export const toneOf = (keys: { readonly shiftKey: boolean; readonly ctrlKey: boolean; readonly altKey: boolean }): ArrowTone =>
  keys.shiftKey ? 'good' : keys.ctrlKey || keys.altKey ? 'bad' : 'neutral';

/** Adds a stroke. The same one again takes it away, and in another colour it changes to that. */
export function addStroke(strokes: readonly Stroke[], stroke: Stroke): readonly Stroke[] {
  const there = strokes.find(({ from, to }) => from === stroke.from && to === stroke.to);
  const rest = strokes.filter((one) => one !== there);
  return there?.tone === stroke.tone ? rest : [...rest, stroke];
}

/** The contract takes this many arrows and this many squares, the newest. */
const MOST_DRAWN = 20;

/** What the player has drawn on the position on the board, as a question to the coach carries it (`drawn` in docs/api.md). */
export function drawnOn(drawing: Drawing | null, fen: string): { readonly arrows: readonly { readonly from: string; readonly to: string }[]; readonly squares: readonly string[] } | null {
  if (!drawing || drawing.fen !== fen || drawing.strokes.length === 0) return null;
  const { strokes } = drawing;
  return {
    arrows: strokes.filter(({ from, to }) => from !== to).slice(-MOST_DRAWN).map(({ from, to }) => ({ from, to })),
    squares: strokes.filter(({ from, to }) => from === to).slice(-MOST_DRAWN).map(({ from }) => from),
  };
}
