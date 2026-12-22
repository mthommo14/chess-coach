import type { GameReview, ReviewMove } from '@/api/types';

import { gradeCounts, gradeOf, isMarked, lineSteps, nextStop, playPly, positionName, positions, START } from './reviewModel';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const move = (ply: number, san: string, uci: string, fen: string, by: 'you' | 'opponent', more: Partial<ReviewMove> = {}): ReviewMove => ({
  ply, san, uci, fen_before: fen, label: 'Best', by, eval_cp: 20, win: 52, best: san, clock_s: 590, spent_s: 2, puzzles: [],
  mark: null, comment: '', best_line: [], reply_line: [], stop: false, ...more,
});
const MOVES = [
  move(1, 'e4', 'e2e4', START, 'you', { mark: 'book' }),
  move(2, 'e5', 'e7e5', AFTER_E4, 'opponent', { label: 'Mistake', stop: true }),
  move(3, 'Nf3', 'g1f3', AFTER_E5, 'you', { stop: true }),
];
const review = { moves: MOVES, moments: [] } as unknown as GameReview;

test('there is a position for the start and after every move, the last included', () => {
  const all = positions(MOVES);
  expect(all).toHaveLength(4);
  expect(all[0]).toEqual({ fen: START, lastMove: null, move: null });
  expect(all[1]!.fen).toBe(AFTER_E4);
  expect(all[3]!.fen).toContain('5N2');
  expect(all[3]!.lastMove).toEqual({ from: 'g1', to: 'f3' });
});

test('a mark says more than the label', () => {
  expect(MOVES.map(gradeOf)).toEqual(['book', 'mistake', 'best']);
  expect(gradeOf({ label: 'Excellent', mark: 'brilliant' })).toBe('brilliant');
});

test('grades are counted for each side, the empty ones too', () => {
  const counts = gradeCounts(MOVES);
  expect(counts.map((row) => row.name)).toEqual(['Brilliant', 'Best', 'Excellent', 'Good', 'Book', 'Inaccuracy', 'Mistake', 'Blunder']);
  expect(counts.find((row) => row.grade === 'book')).toEqual({ grade: 'book', name: 'Book', you: 1, them: 0 });
  expect(counts.find((row) => row.grade === 'mistake')).toEqual({ grade: 'mistake', name: 'Mistake', you: 0, them: 1 });
  expect(counts.find((row) => row.grade === 'blunder')).toEqual({ grade: 'blunder', name: 'Blunder', you: 0, them: 0 });
});

test('the list marks the stops, the slips and the brilliant moves', () => {
  expect(MOVES.map(isMarked)).toEqual([false, true, true]);
  expect(isMarked({ label: 'Best', mark: 'brilliant', stop: false })).toBe(true);
  expect(isMarked({ label: 'Inaccuracy', mark: null, stop: false })).toBe(true);
});

test('Next goes from stop to stop', () => {
  expect(nextStop(MOVES, 0)).toBe(2);
  expect(nextStop(MOVES, 2)).toBe(3);
  expect(nextStop(MOVES, 3)).toBeNull();
});

test('a line is played out as far as it is legal', () => {
  const steps = lineSteps(AFTER_E4, [{ uci: 'e7e5', san: 'e5' }, { uci: 'e2e4', san: 'e4' }]);
  expect(steps).toHaveLength(1);
  expect(steps[0]!.fen).toContain('4p3/4P3');
});

test('playing on starts at the player’s next move', () => {
  expect(playPly(review, 0)).toBe(1);
  expect(playPly(review, 1)).toBe(3);
  expect(playPly(review, 3)).toBeNull();
});

test('a position is named after the move that led to it', () => {
  expect(positionName(review, 0)).toBe('Start');
  expect(positionName(review, 2)).toBe('1...e5');
});
