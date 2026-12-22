// What each side has taken, worked out from the position alone. Pure.
import type { PieceCode } from '@/features/board/pieceSvgs';

const START = { p: 8, n: 2, b: 2, r: 2, q: 1 } as const;
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 } as const;
const ORDER = ['p', 'n', 'b', 'r', 'q'] as const;

export interface Material {
  /** The other side's pieces this side has taken, pawns first. */
  readonly taken: readonly PieceCode[];
  /** Points ahead, 0 when level or behind. */
  readonly lead: number;
}

function count(fen: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const char of fen.split(' ')[0] ?? '') if (/[a-z]/i.test(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  return counts;
}

/** `start` is where the line began: a position set up by hand has nothing taken yet. */
export function material(fen: string, start?: string): { readonly white: Material; readonly black: Material } {
  const counts = count(fen);
  const before = start ? count(start) : null;
  const left = (kind: (typeof ORDER)[number], white: boolean) => counts.get(white ? kind.toUpperCase() : kind) ?? 0;
  const missing = (white: boolean) =>
    ORDER.flatMap((kind) => {
      const code = `${white ? 'w' : 'b'}${kind.toUpperCase()}` as PieceCode;
      return Array.from({ length: Math.max(0, (before ? (before.get(white ? kind.toUpperCase() : kind) ?? 0) : START[kind]) - left(kind, white)) }, () => code);
    });
  const points = (white: boolean) => ORDER.reduce((sum, kind) => sum + VALUE[kind] * left(kind, white), 0);
  const lead = points(true) - points(false);
  return { white: { taken: missing(false), lead: Math.max(0, lead) }, black: { taken: missing(true), lead: Math.max(0, -lead) } };
}
