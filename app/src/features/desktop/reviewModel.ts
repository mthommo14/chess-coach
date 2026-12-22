// Reading a game review: which position a ply shows, what to say about a moment, and which moves to offer. Pure.
import { Chess } from 'chess.js';

import type { GameReview, ReviewMoment, ReviewMove } from '@/api/types';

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

/** The squares a move in SAN goes between, or null when it cannot be read in this position. */
export function sanSquares(fen: string, san: string | null): { readonly from: string; readonly to: string } | null {
  if (!san) return null;
  try {
    const move = new Chess(fen).move(san);
    return { from: move.from, to: move.to };
  } catch {
    return null;
  }
}

/** Where a review opens: just before the player's costliest moment, or the first one, or the start. */
export function openingPly(review: GameReview): number {
  const mine = review.moments.filter((moment) => moment.by === 'you');
  const worst = mine.reduce<ReviewMoment | null>(
    (best, moment) => (best === null || moment.win_before - moment.win_after > best.win_before - best.win_after ? moment : best),
    null,
  );
  const moment = worst ?? review.moments[0];
  return moment ? moment.ply - 1 : 0;
}

const LABEL_NOUN: Record<string, string> = { Inaccuracy: 'an inaccuracy', Mistake: 'a mistake', Blunder: 'a blunder' };

/** What happened at a moment, from the stored numbers alone. The better move is left out until it is asked for. */
export function momentText(moment: ReviewMoment): string {
  const who = moment.by === 'you' ? 'You' : 'They';
  const whose = moment.by === 'you' ? 'Your' : 'Their';
  const noun = LABEL_NOUN[moment.label];
  const change = `${whose} win chance went from ${Math.round(moment.win_before)}% to ${Math.round(moment.win_after)}%.`;
  return `${who} played ${moment.move}${noun ? `, ${noun}` : ''}. ${change}`;
}

/** The nearest ply at or before `ply` where the player is to move, so there is something to play. */
export function decisionPly(review: GameReview, ply: number): number | null {
  for (let at = Math.min(ply, review.moves.length - 1); at >= 0; at -= 1) {
    if (review.moves[at]!.by === 'you') return at;
  }
  return null;
}

/** The ply before the move with puzzles that is closest to `ply`, or null when the game has none. */
export function nearestPuzzlePly(review: GameReview, ply: number): number | null {
  let best: number | null = null;
  for (const move of review.moves) {
    if (move.puzzles.length === 0) continue;
    const at = move.ply - 1;
    if (best === null || Math.abs(at - ply) < Math.abs(best - ply)) best = at;
  }
  return best;
}

export function positionName(review: GameReview, ply: number): string {
  const move = ply > 0 ? review.moves[ply - 1] : undefined;
  return move ? plyName(ply, move.san) : 'Start';
}

/** Graph points for a review: x in 0 to 1 by ply, and White's score. */
export function graphPoints(moves: readonly ReviewMove[]): { readonly ply: number; readonly x: number; readonly cp: number }[] {
  return moves.map((move) => ({ ply: move.ply, x: move.ply / moves.length, cp: move.eval_cp }));
}
