// Reading a game review: which position a ply shows, what to say about a moment, and which moves to offer. Pure.
import { Chess } from 'chess.js';

import type { GameReview, ReviewMoment, ReviewMove } from '@/api/types';

import { mateIn, plyName } from './format';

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

/** The position a moment is about, which is the one on the board: "After 42.Be5 · Black to move". */
export function momentPlace(moment: ReviewMoment): string {
  const side = moment.fen.split(' ')[1] === 'b' ? 'Black' : 'White';
  return `${moment.their_last_move ? `After ${moment.their_last_move}` : 'At the start'} · ${side} to move`;
}

/**
 * What happened at a moment, from the stored numbers alone. The better move is left out until it is asked for.
 * `cpBefore` is White's score in the position, which says when a forced mate was missed.
 */
export function momentText(moment: ReviewMoment, cpBefore: number | null = null): string {
  const who = moment.by === 'you' ? 'You' : 'They';
  const whose = moment.by === 'you' ? 'Your' : 'Their';
  const noun = LABEL_NOUN[moment.label];
  const change = `${whose} win chance went from ${Math.round(moment.win_before)}% to ${Math.round(moment.win_after)}%.`;
  const mate = cpBefore === null ? null : mateIn(cpBefore);
  const mover = moment.fen.split(' ')[1] === 'b' ? -1 : 1;
  const missed = mate !== null && mate * mover > 0 && moment.win_after < 100 ? ` and missed mate in ${Math.abs(mate)}` : '';
  return `${who} played ${moment.move}${missed || (noun ? `, ${noun}` : '')}. ${change}`;
}

/** The engine's line without its first move, as whole moves that may wrap between them: ["43.Bg3+ Kxg3", "44.Qe2"]. */
export function lineAfter(moment: ReviewMoment): string[] {
  const tokens = (moment.best_line ?? '').replace(/(\d+\.+)\s+/g, '$1').split(/\s+/).filter(Boolean);
  const out: string[] = [];
  tokens.slice(1).forEach((token, index) => {
    if (/^\d+\./.test(token)) out.push(token);
    else if (index === 0) out.push(`${/^\d+/.exec(tokens[0]!)?.[0] ?? ''}...${token}`);
    else out[out.length - 1] += ` ${token}`;
  });
  return out;
}

/** The move to play from this position on, counted as the API does: the player's own next move, or null after the last. */
export function playPly(review: GameReview, ply: number): number | null {
  return review.moves.find((move) => move.ply > ply && move.by === 'you')?.ply ?? null;
}

/** The position before the next key moment. After the last one it starts again; null when the game has none. */
export function nextMomentPly(review: GameReview, ply: number): number | null {
  const next = review.moments.find((moment) => moment.ply - 1 > ply) ?? review.moments[0];
  return next ? next.ply - 1 : null;
}

export function positionName(review: GameReview, ply: number): string {
  const move = ply > 0 ? review.moves[ply - 1] : undefined;
  return move ? plyName(ply, move.san) : 'Start';
}

/** Graph points for a review: x in 0 to 1 by ply, and White's score. */
export function graphPoints(moves: readonly ReviewMove[]): { readonly ply: number; readonly x: number; readonly cp: number }[] {
  return moves.map((move) => ({ ply: move.ply, x: move.ply / moves.length, cp: move.eval_cp }));
}
