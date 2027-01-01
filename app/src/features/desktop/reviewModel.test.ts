import type { MoveLabel, ReviewMove } from '@/api/types';

import shared from '../../../../docs/shared.json';

import { BADGE, ON_BADGE } from './board/GradeMark';
import { gradeName, gradeOf, hasBetter, isBad, isBest, isColoured, isMarked, worthMarking } from './reviewModel';

const move = (ply: number, by: 'you' | 'opponent', more: Partial<ReviewMove> = {}): ReviewMove => ({
  ply, san: 'e4', uci: 'e2e4', fen_before: '', label: 'Best', by, eval_cp: 20, win: 52, best: null, clock_s: null, spent_s: null, puzzles: [],
  mark: null, comment: '', best_comment: null, best_line: [], reply_line: [], close_call: null, stop: false, ...more,
});
const MOVES = [move(1, 'you', { mark: 'book' }), move(2, 'opponent', { label: 'Mistake', stop: true }), move(3, 'you', { stop: true })];

test('the labels are those that the engine has, by the names that it has for them', () => {
  // All that the type has, or this does not compile.
  const labels: Record<MoveLabel, true> = { Great: true, Best: true, Excellent: true, Good: true, Inaccuracy: true, Mistake: true, Miss: true, Blunder: true };
  expect(Object.keys(labels)).toEqual(shared.labels);
  expect(Object.keys(labels).map((label) => gradeName(gradeOf({ label: label as MoveLabel, mark: null })))).toEqual(shared.labels);
});

test('a miss let something go, and a great move did not', () => {
  const [great, miss] = [gradeOf({ label: 'Great', mark: null }), gradeOf({ label: 'Miss', mark: null })];
  expect([great, miss].map((grade) => [isBad(grade), isColoured(grade), isBest(grade), worthMarking(grade)])).toEqual([[false, false, true, true], [true, true, false, true]]);
  expect(hasBetter(move(1, 'you', { label: 'Miss', san: 'Bf8', best: 'Bg7' }))).toBe(true);
  expect(hasBetter(move(1, 'you', { label: 'Great', san: 'Bf8', best: 'Bg7' }))).toBe(false);
});

test('every badge can be told from the others without its colour', () => {
  const signs = [...new Set(Object.values(BADGE))].map((badge) => JSON.stringify(ON_BADGE[badge]));
  expect(new Set(signs).size).toBe(signs.length);
  expect(ON_BADGE.great).toEqual({ sign: '!' });
});

test('a mark says more than the label', () => {
  expect(MOVES.map(gradeOf)).toEqual(['book', 'mistake', 'best']);
  expect(gradeOf({ label: 'Excellent', mark: 'brilliant' })).toBe('brilliant');
});

test('the list marks the stops, the slips and the brilliant moves', () => {
  expect(MOVES.map(isMarked)).toEqual([false, true, true]);
  expect(isMarked({ label: 'Best', mark: 'brilliant', stop: false })).toBe(true);
  expect(isMarked({ label: 'Inaccuracy', mark: null, stop: false })).toBe(true);
});

test('a mate missed or allowed is a grade of its own, and gave something away', () => {
  expect(gradeName(gradeOf({ label: 'Good', mark: 'missed_mate' }))).toBe('Missed mate');
  expect(isMarked({ label: 'Good', mark: 'allowed_mate', stop: false })).toBe(true);
  expect((['missed_mate', 'inaccuracy', 'blunder'] as const).every(isBad)).toBe(true);
  expect((['book', 'good', 'brilliant'] as const).some(isBad)).toBe(false);
});
