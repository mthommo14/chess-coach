// Reading a game review: which position a ply shows, what to say about a moment, and which moves to offer. Pure.
import { Chess } from 'chess.js';

import type { GameReview, Move, MoveMark, ReviewMove, TriedMove } from '@/api/types';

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

export type Grade = MoveMark | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

const NAMES: Record<Grade, string> = {
  brilliant: 'Brilliant',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  book: 'Book',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
  missed_mate: 'Missed mate',
  allowed_mate: 'Allowed mate',
};
/** The rows of the report, from the best down. */
const COUNTED: readonly Grade[] = ['brilliant', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'blunder'];
const MATES: ReadonlySet<Grade> = new Set(['missed_mate', 'allowed_mate']);
const WORTH_MARKING: ReadonlySet<Grade> = new Set(['brilliant', 'inaccuracy', 'mistake', 'blunder', ...MATES]);
const NOTHING_BETTER: ReadonlySet<Grade> = new Set(['brilliant', 'best', 'book']);

export function gradeOf(move: Pick<ReviewMove, 'label' | 'mark'>): Grade {
  return move.mark ?? (move.label.toLowerCase() as Grade);
}

export function gradeName(grade: Grade): string {
  return NAMES[grade];
}

/** Whether the player gets another go at a move: one of their own that the review stops at and that could be better. */
export function canRetry(move: Pick<ReviewMove, 'label' | 'mark' | 'stop' | 'by'>): boolean {
  return move.by === 'you' && move.stop && !NOTHING_BETTER.has(gradeOf(move));
}

export const worthMarking = (grade: Grade) => WORTH_MARKING.has(grade);

/** Whether a move is worth marking in the list: a stop of the review, a slip or something brilliant. */
export function isMarked(move: Pick<ReviewMove, 'label' | 'mark' | 'stop'>): boolean {
  return move.stop || worthMarking(gradeOf(move));
}

/** The grade a move counts under in the report: a mate missed or allowed goes by the move's own label. */
export function countedGrade(move: Pick<ReviewMove, 'label' | 'mark'>): Grade {
  const grade = gradeOf(move);
  return MATES.has(grade) ? (move.label.toLowerCase() as Grade) : grade;
}

/** How many moves of each grade each side made. */
export function gradeCounts(moves: readonly ReviewMove[]) {
  return COUNTED.map((grade) => {
    const all = moves.filter((move) => countedGrade(move) === grade);
    const you = all.filter((move) => move.by === 'you').length;
    return { grade, name: NAMES[grade], you, them: all.length - you };
  });
}

/** A move that gave something away, with the grade it counts under. */
export interface Costly {
  readonly ply: number;
  readonly grade: Grade;
}
const COSTLY: ReadonlySet<Grade> = new Set(['inaccuracy', 'mistake', 'blunder']);

/** The player's own costly moves: a dot each over the graph, as many of a colour as the report counts. */
export function costlyMoves(moves: readonly ReviewMove[]): Costly[] {
  return moves
    .filter((move) => move.by === 'you' && COSTLY.has(countedGrade(move)))
    .map((move) => ({ ply: move.ply, grade: countedGrade(move) }));
}

/** Another try at a move, as it is shown beside the best one. */
export interface Tried extends TriedMove {
  /** Stockfish rates it no lower than its own first choice. */
  readonly level: boolean;
}

/**
 * A try is searched on its own, so it can come out a little above the best move, which was searched with the game.
 * The two are level then, and take the best move's score, so no two numbers on screen disagree.
 */
export function besideBest(moves: readonly ReviewMove[], ply: number, tried: TriedMove): Tried {
  // The position before the move has the score of the best move in it.
  const best = moves[ply - 2]?.eval_cp ?? null;
  const sign = ply % 2 === 1 ? 1 : -1;
  const level = tried.label !== 'Best' && !tried.played && best !== null && sign * (tried.eval_cp - best) >= 0;
  return { ...tried, level, eval_cp: level ? best : tried.eval_cp };
}

/** What the player's own move had cost, for beside the better one. Null when it cost nothing. */
export function whatItCost(move: ReviewMove): string | null {
  return COSTLY.has(countedGrade(move)) ? `In the game you played ${plyName(move.ply, move.san)}. ${move.comment}` : null;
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
