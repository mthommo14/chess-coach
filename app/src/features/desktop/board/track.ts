// Which piece went where from one position to the next, and whose move it was. Pure.
import type { Color } from '@/api/types';
import { diffPieces, type BoardPiece } from '@/features/board/pieces';

import type { Way } from './glide';

/** A move that a hand made on the board, until the position says what became of it. */
export interface Tried {
  readonly fen: string;
  readonly from: string;
  readonly to: string;
  readonly dragged: boolean;
}

/** The pieces on the board and how they got there from the position before. */
export interface Track {
  readonly fen: string | null;
  readonly orientation: Color;
  readonly size: number;
  readonly pieces: readonly BoardPiece[];
  readonly taken: readonly BoardPiece[];
  readonly moved: ReadonlySet<string>;
  readonly way: Way;
  /** The square that a hand put a piece on. */
  readonly put: string | null;
  /** Something was taken, also when it is not drawn. */
  readonly takes: boolean;
  /** Whether the change is one the eye can follow; anything bigger is shown at once. */
  readonly glide: boolean;
}

const byId = (a: BoardPiece, b: BoardPiece) => (a.id < b.id ? -1 : 1);
const NO_SQUARES: ReadonlySet<string> = new Set();

/**
 * The pieces of `fen`, followed from where they stood. `tried` is what a hand has just done, and `steps` says that the
 * player goes along moves that are there already.
 */
export function follow(before: Track | null, fen: string | null, orientation: Color, size: number, tried: Tried | null, steps: boolean): Track {
  const still = { fen, orientation, size, taken: [], takes: false, moved: NO_SQUARES, way: 'shown', put: null, glide: false } as const;
  if (before && before.fen === fen) return { ...before, ...still };
  if (fen === null) return { ...still, pieces: [] };
  const pieces = diffPieces(before?.pieces ?? [], fen);
  const squares = new Map(before?.pieces.map((piece) => [piece.id, piece.square]));
  const ids = new Set(pieces.map((piece) => piece.id));
  const moved = new Set(pieces.filter((piece) => squares.has(piece.id) && squares.get(piece.id) !== piece.square).map((piece) => piece.id));
  const taken = before ? before.pieces.filter((piece) => !ids.has(piece.id)) : [];
  const glide = squares.size > 0 && moved.size > 0 && moved.size <= 2 && taken.length <= 1 && before!.orientation === orientation && before!.size === size;
  const mine = tried !== null && tried.fen === before?.fen && pieces.some((piece) => piece.square === tried.to && moved.has(piece.id));
  // A piece put down by hand is already where it goes, and what it took is gone with it.
  const put = mine && tried.dragged ? tried.to : null;
  const way = put ? 'drag' : mine ? 'press' : steps ? 'step' : 'shown';
  // Sorted by id: a node that keeps its place in the page keeps its transition.
  return { fen, orientation, size, pieces: pieces.sort(byId), taken: glide && !put ? taken : [], moved, way, put, glide, takes: taken.length > 0 };
}
