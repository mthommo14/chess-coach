// How Stockfish plays at a step below its best. Pure. The steps themselves come from the server (`GET /api/steps`), so
// there is one table. The upper ones are Stockfish's own skill level at a small depth; the lower ones make a beginner's
// mistakes on purpose, by the rules of `engine/src/chess_coach/steps.py`, which explains them. Both are held to the same cases.
import { Chess, type Move as ChessMove, type PieceSymbol } from 'chess.js';

import type { BeginnerStep, StockfishStep, Strength } from '@/api/types';

import type { Opponent } from '../store/model';
import { MATE as KEPT_MATE } from './uci';

/** Centipawns for a mate, which nothing else is worth, and for each move it comes earlier. */
export const MATE = 5000;
export const SOONER = 200;
/** A move that turns out this much better or worse than it looks has something to see. */
export const NOTICEABLE = 100;
/** How much of a position's score, beyond the count of the pieces, anybody feels. */
export const FEELING = 100;
const VALUE: Readonly<Record<PieceSymbol, number>> = { p: 100, n: 300, b: 300, r: 500, q: 900, k: 0 };

/** One legal move as Stockfish sees it. */
export interface Seen {
  readonly uci: string;
  /** Centipawns for the side to move. */
  readonly score: number;
  /** The best answer to it. */
  readonly reply: string | null;
}

export const isBeginner = (step: StockfishStep): step is BeginnerStep => 'thinks_of' in step;

/** A score for the side to move, with a mate at the worth it has for a beginner. */
export function scoreOf(own: number): number {
  const moves = KEPT_MATE - Math.abs(own);
  if (moves > KEPT_MATE / 10) return own;
  return own > 0 ? MATE - SOONER * moves : -MATE + SOONER * moves;
}

/** What the move takes, and what a promotion adds, at first sight. */
export const gain = ({ captured, promotion }: Pick<ChessMove, 'captured' | 'promotion'>): number =>
  (captured ? VALUE[captured] : 0) + (promotion ? VALUE[promotion] - VALUE.p : 0);

/** How far the side to move is ahead by the count of the pieces. */
function piecesOf(chess: Chess): number {
  const turn = chess.turn();
  return chess.board().flat().reduce((sum, piece) => sum + (piece ? VALUE[piece.type] * (piece.color === turn ? 1 : -1) : 0), 0);
}

function median(numbers: readonly number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Around zero, as far as `spread`. */
export const gauss = (spread: number): number => spread * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

/** The move a beginner plays, from what Stockfish sees in each of them. `last` is where the other side has just moved to. */
export function pick(
  fen: string,
  last: string | null,
  seen: readonly Seen[],
  step: Pick<BeginnerStep, 'thinks_of' | 'sees' | 'taste'>,
  chance: () => number = Math.random,
  taste: (spread: number) => number = gauss,
): string {
  const chess = new Chess(fen);
  const gains = new Map(chess.moves({ verbose: true }).map((move) => [`${move.from}${move.to}${move.promotion ?? ''}`, gain(move)]));
  const gainOf = ({ uci }: Seen) => gains.get(uci) ?? 0;
  // It always sees that it can take back.
  const some = seen.filter((one) => (one.uci.slice(2, 4) === last && gainOf(one) !== 0) || chance() < step.thinks_of);
  const thoughtOf = some.length > 0 ? some : seen;

  // What the position looks like without seeing anything: the pieces, and a feeling for the rest.
  const pieces = piecesOf(chess);
  const best = Math.max(...seen.map((one) => one.score));
  const looksLike = pieces + Math.max(-FEELING, Math.min(FEELING, best - pieces));
  const ordinary = median(seen.map((one) => best - one.score).filter((less) => less < NOTICEABLE));

  const noticed = new Map<string, boolean>();
  const worth = (one: Seen): number => {
    const onTheFace = looksLike + gainOf(one);
    let { score } = one;
    if (Math.abs(score - onTheFace) >= NOTICEABLE && one.reply !== null) {
      // One threat is seen or overlooked once, whichever move allows it.
      const what = score < onTheFace ? one.reply : one.uci;
      if (!noticed.has(what)) noticed.set(what, chance() < step.sees);
      if (!noticed.get(what)) score = onTheFace - ordinary;
    }
    return score + taste(step.taste);
  };
  return thoughtOf.map((one) => ({ uci: one.uci, worth: worth(one) })).reduce((a, b) => (b.worth > a.worth ? b : a)).uci;
}

// ---------- the steps by name ----------

/** Where nothing has been measured. */
const GENTLE = 3;

/** The strengths to choose from, for a player who does not want the one nearest to their own. */
export const OPPONENTS: readonly { readonly value: Opponent; readonly label: string }[] = [
  { value: 'near', label: 'Near my level' },
  { value: 1, label: 'My first games' },
  { value: 3, label: 'Gentle' },
  { value: 5, label: 'Balanced' },
  { value: 7, label: 'Strong' },
  { value: 10, label: 'Full' },
];

/** The step an opponent plays at. Null until the steps are here, or while it is not known which is near the player's level. */
export function stepOf(opponent: Opponent, steps: readonly StockfishStep[] | null, strength: { readonly level: Strength['level'] | null } | null): StockfishStep | null {
  const wanted = opponent === 'near' ? (strength ? (strength.level ?? GENTLE) : null) : opponent;
  return steps?.find((one) => one.step === wanted) ?? null;
}
