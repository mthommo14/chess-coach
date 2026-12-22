// Reading a game review: which position a ply shows, what to say about a moment, and which moves to offer. Pure.
import { Chess } from 'chess.js';

import type { GameReview, Move, ReviewMove } from '@/api/types';

import { plyName } from './format';

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface ReviewPosition {
  readonly fen: string;
  readonly lastMove: { readonly from: string; readonly to: string } | null;
  /** The move that led here, or null at the start. */
  readonly move: ReviewMove | null;
}

/** The position after each ply, the start first. */
export function positions(moves: readonly ReviewMove[]): ReviewPosition[] {
  const first: ReviewPosition = { fen: moves[0]?.fen_before ?? START, lastMove: null, move: null };
  const rest = moves.map((move, index) => ({
    fen: moves[index + 1]?.fen_before ?? after(move),
    lastMove: { from: move.uci.slice(0, 2), to: move.uci.slice(2, 4) },
    move,
  }));
  return [first, ...rest];
}

function after(move: ReviewMove): string {
  const chess = new Chess(move.fen_before);
  chess.move(uciMove(move.uci));
  return chess.fen();
}

const uciMove = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci.length > 4 ? { promotion: uci[4]! } : {}) });

export type Grade = 'brilliant' | 'best' | 'excellent' | 'good' | 'book' | 'inaccuracy' | 'mistake' | 'blunder';

/** Every grade from the best down, with the words for it. */
export const GRADES: readonly { readonly grade: Grade; readonly name: string; readonly says: string }[] = [
  { grade: 'brilliant', name: 'Brilliant', says: 'is brilliant' },
  { grade: 'best', name: 'Best', says: 'is best' },
  { grade: 'excellent', name: 'Excellent', says: 'is excellent' },
  { grade: 'good', name: 'Good', says: 'is good' },
  { grade: 'book', name: 'Book', says: 'is a book move' },
  { grade: 'inaccuracy', name: 'Inaccuracy', says: 'is an inaccuracy' },
  { grade: 'mistake', name: 'Mistake', says: 'is a mistake' },
  { grade: 'blunder', name: 'Blunder', says: 'is a blunder' },
];

export function gradeOf(move: Pick<ReviewMove, 'label' | 'mark'>): Grade {
  return move.mark ?? (move.label.toLowerCase() as Grade);
}

export function gradeSays(grade: Grade): string {
  return GRADES.find((one) => one.grade === grade)!.says;
}

/** How many moves of each grade each side made, leaving out the grades neither side has. */
export function gradeCounts(moves: readonly ReviewMove[]) {
  return GRADES.map(({ grade, name }) => {
    const all = moves.filter((move) => gradeOf(move) === grade);
    const you = all.filter((move) => move.by === 'you').length;
    return { grade, name, you, them: all.length - you };
  }).filter((row) => row.you + row.them > 0);
}

/** Where Next goes: the next move worth stopping at, or null after the last. */
export function nextStop(moves: readonly ReviewMove[], ply: number): number | null {
  return moves.find((move) => move.ply > ply && move.stop)?.ply ?? null;
}

/** The positions of a line played from `fen`, the start left out. */
export function lineSteps(fen: string, line: readonly Move[]): { readonly fen: string; readonly move: Move }[] {
  const chess = new Chess(fen);
  const out: { fen: string; move: Move }[] = [];
  for (const move of line) {
    try {
      chess.move(uciMove(move.uci));
    } catch {
      break;
    }
    out.push({ fen: chess.fen(), move });
  }
  return out;
}

/** The move to play from this position on, counted as the API does: the player's own next move, or null after the last. */
export function playPly(review: GameReview, ply: number): number | null {
  return review.moves.find((move) => move.ply > ply && move.by === 'you')?.ply ?? null;
}

export function positionName(review: GameReview, ply: number): string {
  const move = ply > 0 ? review.moves[ply - 1] : undefined;
  return move ? plyName(ply, move.san) : 'Start';
}

/** Graph points for a review: x in 0 to 1 by ply, and White's score. */
export function graphPoints(moves: readonly ReviewMove[]): { readonly ply: number; readonly x: number; readonly cp: number }[] {
  return moves.map((move) => ({ ply: move.ply, x: move.ply / moves.length, cp: move.eval_cp }));
}
