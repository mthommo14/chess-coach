// Reading a game review: how good a move was, what it is called, and where to stop next. Pure.
import type { GameReview, MoveMark, ReviewMove } from '@/api/types';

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
const MATES: ReadonlySet<Grade> = new Set(['missed_mate', 'allowed_mate']);
const WORTH_MARKING: ReadonlySet<Grade> = new Set(['brilliant', 'inaccuracy', 'mistake', 'blunder', ...MATES]);

/** The mark a move gets in notation, for the ones worth one. */
export const GRADE_SYMBOL: Partial<Record<Grade, string>> = {
  brilliant: '!!',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
  missed_mate: '?',
  allowed_mate: '??',
};

export function gradeOf(move: Pick<ReviewMove, 'label' | 'mark'>): Grade {
  return move.mark ?? (move.label.toLowerCase() as Grade);
}

export function gradeName(grade: Grade): string {
  return NAMES[grade];
}

const BAD: ReadonlySet<Grade> = new Set(['inaccuracy', 'mistake', 'blunder', ...MATES]);
/** Whether a move gave something away, so that there is something to show. */
export const isBad = (grade: Grade) => BAD.has(grade);

export const worthMarking = (grade: Grade) => WORTH_MARKING.has(grade);

/** Whether there was nothing better. */
export const isBest = (grade: Grade) => grade === 'best' || grade === 'brilliant';

/** Whether there was a better move that can be named. */
export const hasBetter = (move: Pick<ReviewMove, 'best' | 'san' | 'label' | 'mark'>): boolean => Boolean(move.best) && move.best !== move.san && isBad(gradeOf(move));

/** Whether it is named: from a player who can still look for it, it is kept back. `told` has the moves whose better one was told. */
export const tellsBetter = (move: Pick<ReviewMove, 'best' | 'san' | 'label' | 'mark' | 'by' | 'ply'>, told: readonly number[]): boolean => hasBetter(move) && (move.by !== 'you' || told.includes(move.ply));

/** Whether a move is worth marking in the list: a stop of the review, a slip or something brilliant. */
export function isMarked(move: Pick<ReviewMove, 'label' | 'mark' | 'stop'>): boolean {
  return move.stop || worthMarking(gradeOf(move));
}

/**
 * The moments a review talks about, by their ply: the moves that cost the most, and at most two good ones, a brilliant
 * move before an answer that did not let a mistake go. The last move of a game is no moment for being the last.
 */
export function momentsOf({ moments, moves }: Pick<GameReview, 'moments' | 'moves'>): readonly number[] {
  const costly = moments.map(({ ply }) => ply);
  const brilliant = moves.filter(({ mark }) => mark === 'brilliant');
  const answers = moves.filter(({ mark, label, stop, ply }) => stop && mark === null && label === 'Best' && ply < moves.length && ply > 1 && isBad(gradeOf(moves[ply - 2]!)));
  const good = [...brilliant, ...answers].slice(0, 2).map(({ ply }) => ply);
  return [...new Set([...costly, ...good])].sort((a, b) => a - b);
}

/** Where Next goes: the next move worth stopping at, or null after the last. */
export function nextStop(moves: readonly ReviewMove[], ply: number): number | null {
  return moves.find((move) => move.ply > ply && move.stop)?.ply ?? null;
}

/** The move worth stopping at before this one, or null when there is none. */
export const previousStop = (moves: readonly ReviewMove[], ply: number): number | null => moves.findLast((move) => move.ply < ply && move.stop)?.ply ?? null;
