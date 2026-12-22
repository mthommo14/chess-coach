import type { Color } from '@/api/types';

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

/** Column and row (0..7, from the top-left as drawn) of a square for the given orientation. */
export function squareToCell(square: string, orientation: Color): { col: number; row: number } {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return orientation === 'white' ? { col: file, row: 7 - rank } : { col: 7 - file, row: rank };
}

export function cellToSquare(col: number, row: number, orientation: Color): string | null {
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;
  const file = orientation === 'white' ? col : 7 - col;
  const rank = orientation === 'white' ? 7 - row : row;
  return `${FILES[file]}${rank + 1}`;
}

/** The square under a point on a board of `size` pixels, or null outside it. */
export function pointToSquare(x: number, y: number, size: number, orientation: Color): string | null {
  const cell = size / 8;
  return cellToSquare(Math.floor(x / cell), Math.floor(y / cell), orientation);
}

export function isLightSquare(square: string): boolean {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return (file + rank) % 2 === 1;
}
