import type { GameReview, ReviewMove } from '@/api/types';

import { gradeName, gradeOf, isBad, isMarked, momentsOf, nextStop, previousStop } from './reviewModel';

const move = (ply: number, by: 'you' | 'opponent', more: Partial<ReviewMove> = {}): ReviewMove => ({
  ply, san: 'e4', uci: 'e2e4', fen_before: '', label: 'Best', by, eval_cp: 20, win: 52, best: null, clock_s: null, spent_s: null, puzzles: [],
  mark: null, comment: '', best_comment: null, best_line: [], reply_line: [], stop: false, ...more,
});
const MOVES = [move(1, 'you', { mark: 'book' }), move(2, 'opponent', { label: 'Mistake', stop: true }), move(3, 'you', { stop: true })];

test('a mark says more than the label', () => {
  expect(MOVES.map(gradeOf)).toEqual(['book', 'mistake', 'best']);
  expect(gradeOf({ label: 'Excellent', mark: 'brilliant' })).toBe('brilliant');
});

test('the list marks the stops, the slips and the brilliant moves', () => {
  expect(MOVES.map(isMarked)).toEqual([false, true, true]);
  expect(isMarked({ label: 'Best', mark: 'brilliant', stop: false })).toBe(true);
  expect(isMarked({ label: 'Inaccuracy', mark: null, stop: false })).toBe(true);
});

test('the moments are what cost the most, and at most two good ones', () => {
  const at = (...plies: number[]) => plies.map((ply) => ({ ply })) as unknown as GameReview['moments'];
  // The answer to the mistake is one, and the last move is not for being the last.
  expect(momentsOf({ moments: at(2), moves: [...MOVES, move(4, 'opponent', { label: 'Mistake', stop: true }), move(5, 'you', { stop: true })] })).toEqual([2, 3]);
  const brilliant = [6, 7, 8].map((ply) => move(ply, 'you', { mark: 'brilliant', stop: true }));
  expect(momentsOf({ moments: at(2), moves: [...MOVES, move(4, 'you'), move(5, 'you'), ...brilliant] })).toEqual([2, 6, 7]);
});

test('Next goes from stop to stop', () => {
  expect(nextStop(MOVES, 0)).toBe(2);
  expect(nextStop(MOVES, 2)).toBe(3);
  expect(nextStop(MOVES, 3)).toBeNull();
});


test('a mate missed or allowed is a grade of its own, and gave something away', () => {
  expect(gradeName(gradeOf({ label: 'Good', mark: 'missed_mate' }))).toBe('Missed mate');
  expect(isMarked({ label: 'Good', mark: 'allowed_mate', stop: false })).toBe(true);
  expect((['missed_mate', 'inaccuracy', 'blunder'] as const).every(isBad)).toBe(true);
  expect((['book', 'good', 'brilliant'] as const).some(isBad)).toBe(false);
});

test('Previous goes back over the same stops', () => {
  expect(previousStop(MOVES, 3)).toBe(2);
  expect(previousStop(MOVES, 2)).toBeNull();
});
