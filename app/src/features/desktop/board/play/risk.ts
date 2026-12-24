// The piece a move leaves to be taken, for a warning before Stockfish answers. Pure. It counts what is taken on one
// square until taking back no longer pays, by the rules, so a pinned piece takes nothing and one that is guarded well
// enough is safe. What it cannot see, Stockfish is asked: see `useOpponent` in drive/Drivers.tsx.
import { Chess, type PieceSymbol, type Square } from 'chess.js';

const WORTH: Readonly<Record<PieceSymbol, number>> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** Only pieces are looked at, not pawns. */
const PIECE = 3;
/** The least that counts as losing one: a piece for a pawn, or a rook for a bishop. */
const LEAST = 2;
export const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;

interface Stands {
  readonly piece: PieceSymbol;
  readonly square: string;
}

export interface Risk extends Stands {
  /** What can take it. */
  readonly by: Stands;
}

interface Taking {
  readonly worth: number;
  readonly from: Square;
}

/** What the side to move wins on a square when it begins with its cheapest piece, and both stop when it no longer pays. */
function taking(chess: Chess, square: Square): Taking | null {
  const target = chess.get(square);
  if (!target) return null;
  // The king takes last.
  const cost = (one: Square) => WORTH[chess.get(one)!.type] || 99;
  for (const from of chess.attackers(square, chess.turn()).sort((a, b) => cost(a) - cost(b))) {
    let promotion;
    try {
      ({ promotion } = chess.move({ from, to: square, promotion: 'q' }));
    } catch {
      // It is pinned, or its king is in check.
      continue;
    }
    const worth = WORTH[target.type] + (promotion ? WORTH.q - WORTH.p : 0) - Math.max(0, taking(chess, square)?.worth ?? 0);
    chess.undo();
    return { worth, from };
  }
  return null;
}

/** What a move costs: the most that can be taken after it, less what it took itself. */
function costOf(chess: Chess, uci: string): { readonly cost: number; readonly risk: Risk | null } {
  const { color, captured, promotion } = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const won = (captured ? WORTH[captured] : 0) + (promotion ? WORTH[promotion] - WORTH.p : 0);
  let most = 0;
  let risk: Risk | null = null;
  for (const piece of chess.isGameOver() ? [] : chess.board().flat()) {
    if (!piece || piece.color !== color || WORTH[piece.type] < PIECE) continue;
    const taken = taking(chess, piece.square);
    if (!taken || taken.worth <= most) continue;
    most = taken.worth;
    risk = { piece: piece.type, square: piece.square, by: { piece: chess.get(taken.from)!.type, square: taken.from } };
  }
  chess.undo();
  return { cost: most - won, risk };
}

/** The piece that `uci` loses, or null when it loses none, or when every other move would lose one too. */
export function riskOf(fen: string, uci: string): Risk | null {
  const chess = new Chess(fen);
  const { cost, risk } = costOf(chess, uci);
  if (!risk || cost < LEAST) return null;
  const others = chess.moves({ verbose: true }).map(({ from, to, promotion = '' }) => `${from}${to}${promotion}`);
  return others.some((other) => costOf(chess, other).cost < LEAST) ? risk : null;
}

/** The risk as Stockfish would use it, or null when it has something better to do than to take the piece. */
export function confirmed(risk: Risk, fen: string, best: string): Risk | null {
  if (best.slice(2, 4) !== risk.square) return null;
  const square = best.slice(0, 2);
  const piece = new Chess(fen).get(square as Square)?.type;
  return piece ? { ...risk, by: { piece, square } } : null;
}

/** "Your rook on a3 can be taken" */
export const riskTitle = ({ piece, square }: Risk): string => `Your ${PIECE_NAMES[piece]} on ${square} can be taken`;
export const riskWords = (risk: Risk): string => `${riskTitle(risk)} by the ${PIECE_NAMES[risk.by.piece]} on ${risk.by.square}.`;
