// What a hand may do on the board: which pieces it can pick up, where they can go, moves lined up while the other side
// is thinking, and what the player draws. Pure.
import type { ArrowTone, BoardState, Color } from '@/api/types';
import { FILES, squareToCell } from '@/features/board/geometry';
import { isPromotionMove, legalDestinations, placementFromFen } from '@/features/board/pieces';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { shownFen } from '../store/line';
import { turnOf, type Board, type Drawn, type Stroke } from '../store/model';
import type { Shape } from './ink';
import type { Pointed } from './overlay';

export type { Drawn as Drawing, Stroke } from '../store/model';

export type Destinations = ReadonlyMap<string, readonly string[]>;

const SQUARES = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((rank) => FILES.map((file) => `${file}${rank}`));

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

/** Whether a piece goes so, whatever is in its way. A king also goes to where it castles while `rights`, from a FEN, has that. */
function goes(code: PieceCode, from: string, to: string, rights: string): boolean {
  // Seen from the mover's own side, so that a pawn goes to smaller rows.
  const side: Color = code[0] === 'w' ? 'white' : 'black';
  const [start, end] = [squareToCell(from, side), squareToCell(to, side)];
  const [dx, dy] = [Math.abs(end.col - start.col), Math.abs(end.row - start.row)];
  if (dx + dy === 0) return false;
  const straight = dx === 0 || dy === 0;
  switch (code[1]) {
    case 'P':
      return (dx <= 1 && end.row === start.row - 1) || (dx === 0 && start.row === 6 && end.row === 4);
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
      const wing = to[0] === 'g' ? 'K' : to[0] === 'c' ? 'Q' : null;
      return dy === 0 && from[0] === 'e' && wing !== null && rights.includes(side === 'white' ? wing : wing.toLowerCase());
    }
  }
}

const rightsOf = (fen: string) => fen.split(' ')[2] ?? '-';

/**
 * Where `side`'s pieces might go after the other side's move. Nobody knows yet what will stand where, so only the way a
 * piece moves counts. Whether the move is legal is asked once the position is there.
 */
export function aheadDestinations(fen: string, side: Color): Destinations {
  const rights = rightsOf(fen);
  return new Map(
    placementFromFen(fen)
      .filter(({ code }) => code[0] === side[0])
      .map(({ code, square }) => [square, SQUARES.filter((to) => goes(code, square, to, rights))]),
  );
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

/** Shift draws in green, and Ctrl or Alt in red. */
export const toneOf = (keys: { readonly shiftKey: boolean; readonly ctrlKey: boolean; readonly altKey: boolean }): ArrowTone =>
  keys.shiftKey ? 'good' : keys.ctrlKey || keys.altKey ? 'bad' : 'neutral';

const sameWay = (a: Stroke, b: Stroke) => a.from === b.from && a.to === b.to;

/** Adds what one go of the hand drew. The same again takes it away, and in another colour it changes to that. */
export function addStrokes(strokes: readonly Stroke[], drawn: readonly Stroke[]): readonly Stroke[] {
  const rest = strokes.filter((one) => !drawn.some((other) => sameWay(one, other)));
  if (drawn.every((one) => strokes.some((other) => sameWay(one, other) && one.tone === other.tone))) return rest;
  const go = 1 + Math.max(0, ...strokes.map((one) => one.go ?? 0));
  return [...rest, ...(drawn.length > 1 ? drawn.map((one) => ({ ...one, go })) : drawn)];
}

/** What a shape drawn by hand leaves on the board. A cross is red, whatever the colour is. */
export function strokesOf(shape: Shape, tone: ArrowTone): readonly Stroke[] {
  if (shape.kind === 'arrow') return [{ from: shape.from, to: shape.to, tone }];
  if (shape.kind === 'loop') return shape.squares.map((square) => ({ from: square, to: square, tone }));
  return shape.kind === 'cross' ? [{ from: shape.square, to: shape.square, tone: 'bad' }] : [];
}

/** Takes back what the hand drew last, all of it. */
export function withoutLast(strokes: readonly Stroke[]): readonly Stroke[] {
  const last = strokes.at(-1);
  return strokes.filter((one) => one !== last && (last?.go === undefined || one.go !== last.go));
}

/**
 * What is there once more is drawn. After a question about it a new drawing begins, except with an arrow that goes on from
 * where one of the old ends.
 */
export function drawMore({ strokes, asked }: Pick<Drawn, 'strokes' | 'asked'>, drawn: readonly Stroke[]): readonly Stroke[] {
  const goesOn = strokes.some(({ from, to }) => from !== to && drawn.some((one) => one.from !== one.to && one.from === to));
  return addStrokes(asked && !goesOn && !drawn.every((one) => strokes.some((other) => sameWay(one, other))) ? [] : strokes, drawn);
}

/**
 * What there is to see of a drawing beside the coach's own marks. Where its answer has the same arrow or the same square, the
 * coach's stands there alone: a plan that was drawn turns green and red, move by move.
 */
export function besides({ strokes, asked }: Pick<Drawn, 'strokes' | 'asked'>, arrows: readonly Pointed[], squares: readonly string[]): readonly Stroke[] {
  if (!asked) return strokes;
  const answered = ({ from, to, tone }: Stroke) =>
    from === to ? tone !== 'bad' && squares.includes(from) : arrows.some((one) => !one.quiet && one.from === from && one.to === to);
  return strokes.filter((one) => !answered(one));
}

/** Whether a piece could go so, among what is drawn already: the second arrow of a plan begins where the first one brought the piece. */
export function sense(fen: string, strokes: readonly Stroke[]): (from: string, to: string) => boolean {
  const at = new Map(placementFromFen(fen).map(({ square, code }) => [square, code]));
  for (const { from, to } of strokes) if (from !== to && at.has(from)) at.set(to, at.get(from)!);
  return (from, to) => at.has(from) && goes(at.get(from)!, from, to, rightsOf(fen));
}

/** What is drawn on the position that is on the board now. */
export const drawnNow = (board: Board): Drawn | null => (board.drawn?.fen === shownFen(board) ? board.drawn : null);

/** The contract takes this many of each, the newest. */
const MOST_DRAWN = 20;

/** What the player has drawn on the position on the board, as a question to the coach carries it (`drawn` in docs/api.md). */
export function drawnOn(drawing: Drawn | null, fen: string): BoardState['drawn'] {
  if (!drawing || drawing.fen !== fen || drawing.strokes.length === 0) return null;
  const { strokes } = drawing;
  const marked = (crossed: boolean) => strokes.filter(({ from, to, tone }) => from === to && (tone === 'bad') === crossed).slice(-MOST_DRAWN).map(({ from }) => from);
  return {
    arrows: strokes.filter(({ from, to }) => from !== to).slice(-MOST_DRAWN).map(({ from, to }) => ({ from, to })),
    squares: marked(false),
    crosses: marked(true),
  };
}

/** The same as it is drawn, for a question that was sent with it. */
export const strokesFrom = ({ arrows = [], squares = [], crosses = [] }: NonNullable<BoardState['drawn']>): readonly Stroke[] => [
  ...arrows.map(({ from, to }): Stroke => ({ from, to, tone: 'neutral' })),
  ...squares.map((square): Stroke => ({ from: square, to: square, tone: 'neutral' })),
  ...crosses.map((square): Stroke => ({ from: square, to: square, tone: 'bad' })),
];
