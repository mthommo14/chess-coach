// Why it is checkmate, from the position: who gives check, and why the king cannot get out. Pure.
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

import type { LevelName } from '@/api/types';

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;
const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 10 } as const;
/** Pieces that give check from far away, where something could stand in between. */
const FAR: readonly PieceSymbol[] = ['b', 'r', 'q'];

/** The squares beside this one. */
function beside(square: Square): readonly Square[] {
  const [file, rank] = [square.charCodeAt(0), Number(square[1])];
  return [-1, 0, 1].flatMap((right) => [-1, 0, 1].map((up) => [file + right, rank + up] as const)).flatMap(([x, y]) => {
    const one = `${String.fromCharCode(x)}${y}` as Square;
    return one !== square && x >= 97 && x <= 104 && y >= 1 && y <= 8 ? [one] : [];
  });
}

/** For whom a word of chess has a meaning by itself. */
const knowsNames = (level: LevelName | null) => level === 'strong' || level === 'master';

/**
 * One sentence about a checkmate for who has given it, and a second one for somebody new. Strong players only hear what kind
 * it was. Null where the position is none.
 */
export function mateWords(fen: string, level: LevelName | null): string | null {
  const chess = new Chess(fen);
  if (!chess.isCheckmate()) return null;
  const theirs: Color = chess.turn();
  const mine: Color = theirs === 'w' ? 'b' : 'w';
  const king = chess.findPiece({ type: 'k', color: theirs })[0]!;
  const [from, second] = chess.attackers(king, mine);
  const { type } = chess.get(from!)!;
  const piece = `the ${NAMES[type]} on ${from}`;
  const Piece = `The ${NAMES[type]} on ${from}`;
  const around = beside(king);
  const own = around.filter((square) => chess.get(square)?.color === theirs);
  const forward = around.filter((square) => square[1] === (theirs === 'w' ? '2' : '7'));
  const shut = own.length === around.length;
  const smothered = type === 'n' && shut;
  const backRank = (type === 'r' || type === 'q') && king[1] === (theirs === 'w' ? '1' : '8') && from![1] === king[1] && forward.every((square) => chess.get(square)?.color === theirs);

  if (knowsNames(level)) {
    if (second) return 'Mate by double check.';
    return `${smothered ? 'A smothered mate' : backRank ? 'A back-rank mate' : 'Mate'} with ${piece}.`;
  }
  const rest = level === 'new';
  const squares = own.length > 0 ? 'Every square beside him is taken by his own pieces or guarded by yours.' : 'You guard every square beside him.';
  if (second) return `Two pieces give check at once, and the king has nowhere to go.${rest ? ' Nobody can take both of them.' : ''}`;
  if (around.includes(from!)) {
    const [guard] = chess.attackers(from!, mine).map((square) => chess.get(square)!.type).sort((a, b) => WORTH[a] - WORTH[b]);
    return `${Piece} is guarded by your ${NAMES[guard!]}, so the king cannot take ${type === 'q' ? 'her' : 'it'}.${rest ? ` ${squares}` : ''}`;
  }
  const help = FAR.includes(type) ? ' Nobody can take it or step in between.' : ' Nobody can take it.';
  if (shut) return `${Piece} gives check, and the king is shut in by his own pieces.${rest ? help : ''}`;
  if (backRank) return `${Piece} gives check along the last row, and the king's own pieces stand in his way.${rest ? help : ''}`;
  return `${Piece} gives check, and the king has nowhere to go.${rest ? ` ${squares}` : ''}`;
}
