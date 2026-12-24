// What a printed diagram in the talk shows, worked out from what the coach has put on the board: the position, the move that
// led to it, the squares and arrows that belong to it, and the moves that can be pressed beside it. Pure.
import type { BoardArrow, BoardEvent } from '@/api/types';

import { ends, type LastMove } from '../store/line';
import { endOf, type Spot } from './messages';
import { positionsOf, type KnownLine } from './moves';
import { halfOf } from './sheetRows';

export interface Printed {
  readonly fen: string;
  readonly flip: boolean;
  /** The move that led there, where it is known. */
  readonly last: LastMove | null;
  readonly arrows: readonly BoardArrow[];
  readonly squares: readonly string[];
}

/** How many of its moves an event plays by itself, which is where its diagram is taken. */
export const pointIn = ({ moves, point }: BoardEvent): number => Math.min(moves.length, point ?? moves.length);

/** The move that led to a place in one of the lines. */
function lastOf({ ply, fen }: Extract<Spot, { kind: 'ply' }>, lines: readonly KnownLine[]): LastMove | null {
  const line = lines.find((one) => ply > 0 && positionsOf(one)[ply] === fen);
  return line ? ends(line.moves[ply - 1]!.uci) : null;
}

/** The arrows and the squares of an event are about the position it begins with. `lines` are those of the boards. */
export function printedOf(spot: Spot, lines: readonly KnownLine[] = []): Printed {
  if (spot.kind === 'ply') return { fen: spot.fen, flip: spot.flip, last: lastOf(spot, lines), arrows: [], squares: [] };
  const { event } = spot;
  const at = pointIn(event);
  const last = at === 0 ? event.lead?.moves.at(-1) : event.moves[at - 1];
  return { fen: endOf(event), flip: event.orientation === 'black', last: last ? ends(last.uci) : null, arrows: at === 0 ? event.arrows : [], squares: at === 0 ? event.highlights : [] };
}

export interface PrintedMove {
  /** "5." before White's move, "5..." before the first one when it is Black's, and nothing before the others. */
  readonly number: string;
  readonly san: string;
  /** How many moves have been played with it. */
  readonly at: number;
  /** The position after it, and its two squares. */
  readonly fen: string;
  readonly last: LastMove;
}

/** The moves of an event, as far as they are legal. */
export function movesOf({ fen, moves }: BoardEvent): readonly PrintedMove[] {
  const first = halfOf(fen);
  return positionsOf({ start: fen, moves })
    .slice(1)
    .map((after, index) => {
      const { san, uci } = moves[index]!;
      const half = first + index;
      const number = Math.floor(half / 2);
      return { san, at: index + 1, number: half % 2 === 0 ? `${number}.` : index === 0 ? `${number}...` : '', fen: after, last: ends(uci) };
    });
}

/** After how many moves of an event a position comes up in it. Null when it does not, or before them all. */
export function placeIn({ fen: start, moves }: BoardEvent, fen: string): number | null {
  const at = positionsOf({ start, moves }).indexOf(fen);
  return at > 0 ? at : null;
}

// ---------- the print itself ----------

/** So many lines go through a square, and this much of the way between two of them is ink. */
const LINES = 6;
const INK = 0.3;

/** The part of one line that lies in a square whose corner is the origin: a band along the diagonal from corner to corner. */
function band(from: number, to: number): readonly (readonly [number, number])[] {
  const right = (sum: number) => [Math.min(1, sum), sum - Math.min(1, sum)] as const;
  const left = (sum: number) => [sum - Math.min(1, sum), Math.min(1, sum)] as const;
  const passes = from < 1 && to > 1;
  return [right(from), ...(passes ? [[1, 0] as const] : []), right(to), left(to), ...(passes ? [[0, 1] as const] : []), left(from)];
}

const round = (value: number) => Number(value.toFixed(3));

/** The dark squares of a printed board, hatched, in squares of 1. The lines run on from one square to the next. */
export const HATCHED = Array.from({ length: 64 }, (_, index) => [index % 8, index >> 3] as const)
  .filter(([x, y]) => (x + y) % 2 === 1)
  .flatMap(([x, y]) =>
    Array.from({ length: LINES }, (_, line) => {
      const middle = ((line + 0.5) * 2) / LINES;
      const half = INK / LINES;
      return `M${band(middle - half, middle + half)
        .map(([dx, dy]) => `${round(x + dx)} ${round(y + dy)}`)
        .join('L')}z`;
    }),
  )
  .join('');
