// The rows of the scoresheet: two moves to a row, and what was tried under the move it left from. Pure.
import type { PlayedMove } from '@/features/puzzle/puzzleMachine';

import type { Line } from '../store/model';

export interface Cell {
  /** The place in the line after this move, counting from 1. */
  readonly ply: number;
  readonly san: string;
}

export type SheetRow =
  /** `white` is null when the line begins with a move by Black, and `ply` is its place all the same. */
  | { readonly kind: 'pair'; readonly number: number; readonly ply: number; readonly white: Cell | null; readonly black: Cell | null }
  | { readonly kind: 'branch'; readonly moves: readonly (Cell & { readonly number: string })[] };

/** Moves tried from a place of the line, which count for nothing. */
export interface Branch {
  readonly from: number;
  /** The position they begin in. After a line that the coach has shown it is not the one on that place. */
  readonly start: string;
  readonly moves: readonly Pick<PlayedMove, 'san'>[];
}

/** The number of the move after this position, counted in half moves from the first. */
export function halfOf(fen: string): number {
  const fields = fen.split(' ');
  return (Number(fields[5]) || 1) * 2 + (fields[1] === 'b' ? 1 : 0);
}

export function rowsOf(line: Pick<Line, 'start' | 'moves'>, branch: Branch | null = null): readonly SheetRow[] {
  const first = halfOf(line.start);
  const rows: SheetRow[] = [];
  const under = (ply: number) => {
    if (!branch || branch.from !== ply || branch.moves.length === 0) return;
    rows.push({
      kind: 'branch',
      moves: branch.moves.map(({ san }, index) => {
        const half = halfOf(branch.start) + index;
        return { ply: index + 1, san, number: half % 2 === 0 ? `${half / 2}.` : index === 0 ? `${(half - 1) / 2}...` : '' };
      }),
    });
  };
  under(0);
  for (let index = first % 2 === 1 && line.moves.length > 0 ? -1 : 0; index < line.moves.length; index += 2) {
    const cell = (at: number): Cell | null => (line.moves[at] ? { ply: at + 1, san: line.moves[at].san } : null);
    rows.push({ kind: 'pair', number: Math.floor((first + index) / 2), ply: index + 1, white: cell(index), black: cell(index + 1) });
    // `under(0)` has been said already when the line begins with a move by Black.
    if (index >= 0) under(index + 1);
    under(index + 2);
  }
  return rows;
}
