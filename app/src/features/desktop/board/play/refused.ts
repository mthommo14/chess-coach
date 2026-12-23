// Why a piece does not go where it was put, in one plain line. Pure.
import { Chess, type Square } from 'chess.js';

import type { PieceCode } from '@/features/board/pieceSvgs';

import { pieceName } from '../pieces';

/** Whether the piece on `from` could go to `to` if it did not matter what happens to its king. */
export function reaches(chess: Chess, from: Square, to: Square): boolean {
  const { type, color } = chess.get(from)!;
  const there = chess.get(to);
  if (there?.color === color) return false;
  if (type !== 'p' || there) return chess.attackers(to, color).includes(from);
  if (from[0] !== to[0]) return false;
  const up = color === 'w' ? 1 : -1;
  const rows = (Number(to[1]) - Number(from[1])) * up;
  const between = `${from[0]}${Number(from[1]) + up}` as Square;
  return rows === 1 || (rows === 2 && from[1] === (color === 'w' ? '2' : '7') && !chess.get(between));
}

export function whyNot(fen: string, from: string, to: string): string {
  const chess = new Chess(fen);
  const piece = chess.get(from as Square);
  if (chess.inCheck()) return 'You are in check, and that does not help.';
  if (!piece) return 'That is not a move here.';
  if (reaches(chess, from as Square, to as Square)) return piece.type === 'k' ? 'Your king would be in check there.' : 'That would leave your king in check.';
  const [, name] = pieceName(`${piece.color}${piece.type.toUpperCase()}` as PieceCode).split(' ');
  return `The ${name} cannot go to ${to}.`;
}
