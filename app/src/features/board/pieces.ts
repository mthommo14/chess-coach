// Board pieces with stable ids, so a move animates the same piece from square to square.
// Positions are matched the way board UIs commonly do it: unchanged pieces keep their id,
// moved pieces are matched to the nearest vanished piece of the same kind, promotions to the
// nearest vanished piece of the same colour, and anything left over was captured.
import { Chess, type Square } from 'chess.js';

import type { PieceCode } from './pieceSvgs';

export interface BoardPiece {
  readonly id: string;
  readonly code: PieceCode;
  readonly square: string;
}

export function placementFromFen(fen: string): { code: PieceCode; square: string }[] {
  const board = new Chess(fen).board();
  const out: { code: PieceCode; square: string }[] = [];
  for (const row of board) {
    for (const cell of row) {
      if (cell) out.push({ code: `${cell.color}${cell.type.toUpperCase()}` as PieceCode, square: cell.square });
    }
  }
  return out;
}

function distance(a: string, b: string): number {
  return Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) + Math.abs(Number(a[1]) - Number(b[1]));
}

let nextId = 0;

/** Pieces for `fen`, reusing ids from `previous` wherever a piece can be followed. */
export function diffPieces(previous: readonly BoardPiece[], fen: string): BoardPiece[] {
  const placement = placementFromFen(fen);
  const unmatchedOld = new Map(previous.map((piece) => [piece.id, piece]));
  const result: (BoardPiece | null)[] = placement.map(() => null);

  // 1. Same piece on the same square.
  placement.forEach((target, index) => {
    for (const piece of unmatchedOld.values()) {
      if (piece.square === target.square && piece.code === target.code) {
        result[index] = piece;
        unmatchedOld.delete(piece.id);
        return;
      }
    }
  });

  // 2. Same kind of piece, nearest first (moves, castling rooks).
  // 3. Same colour, nearest first (promotions).
  const passes: ((piece: BoardPiece, code: PieceCode) => boolean)[] = [
    (piece, code) => piece.code === code,
    (piece, code) => piece.code[0] === code[0],
  ];
  for (const sameKind of passes) {
    placement.forEach((target, index) => {
      if (result[index]) return;
      let best: BoardPiece | null = null;
      for (const piece of unmatchedOld.values()) {
        if (!sameKind(piece, target.code)) continue;
        if (!best || distance(piece.square, target.square) < distance(best.square, target.square)) best = piece;
      }
      if (best) {
        unmatchedOld.delete(best.id);
        result[index] = { id: best.id, code: target.code, square: target.square };
      }
    });
  }

  return placement.map((target, index) => result[index] ?? { id: `p${++nextId}`, ...target });
}

/** Legal destinations for each square of the side to move. */
export function legalDestinations(fen: string): Map<string, string[]> {
  const chess = new Chess(fen);
  const out = new Map<string, string[]>();
  for (const move of chess.moves({ verbose: true })) {
    const list = out.get(move.from) ?? [];
    if (!list.includes(move.to)) list.push(move.to);
    out.set(move.from, list);
  }
  return out;
}

export function isPromotionMove(fen: string, from: string, to: string): boolean {
  const chess = new Chess(fen);
  return chess.moves({ square: from as Square, verbose: true }).some((move) => move.to === to && Boolean(move.promotion));
}

/** The square of the side to move's king when it is in check. */
export function checkSquare(fen: string): string | null {
  const chess = new Chess(fen);
  if (!chess.inCheck()) return null;
  const king = chess.findPiece({ type: 'k', color: chess.turn() })[0];
  return king ?? null;
}
