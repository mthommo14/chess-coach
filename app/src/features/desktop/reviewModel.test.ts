import type { GameReview, ReviewMove, TriedMove } from '@/api/types';

import { besideBest, canRetry, costlyMoves, gradeCounts, gradeName, gradeOf, isMarked, lineSteps, nextStop, playPly, positionName, positions, START, whatItCost } from './reviewModel';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const move = (ply: number, san: string, uci: string, fen: string, by: 'you' | 'opponent', more: Partial<ReviewMove> = {}): ReviewMove => ({
  ply, san, uci, fen_before: fen, label: 'Best', by, eval_cp: 20, win: 52, best: san, clock_s: 590, spent_s: 2, puzzles: [],
  mark: null, comment: '', best_comment: null, best_line: [], reply_line: [], stop: false, ...more,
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

test('a mate missed or allowed is a grade of its own, counted under its label', () => {
  const missed = move(1, 'Kf1', 'e1f1', START, 'you', { label: 'Good', mark: 'missed_mate', stop: true });
  expect(gradeName(gradeOf(missed))).toBe('Missed mate');
  expect(isMarked({ label: 'Good', mark: 'allowed_mate', stop: false })).toBe(true);
  const counts = gradeCounts([missed]);
  expect(counts).toHaveLength(8);
  expect(counts.find((row) => row.grade === 'good')).toMatchObject({ you: 1, them: 0 });
});

test('there is another go at every stop of the player’s own that could be better', () => {
  const stop = { by: 'you', stop: true, mark: null } as const;
  expect(canRetry({ ...stop, label: 'Blunder' })).toBe(true);
  expect(canRetry({ ...stop, label: 'Good' })).toBe(true);
  expect(canRetry({ ...stop, label: 'Excellent', mark: 'missed_mate' })).toBe(true);
  expect(canRetry({ ...stop, label: 'Best' })).toBe(false);
  expect(canRetry({ ...stop, label: 'Good', mark: 'book' })).toBe(false);
  expect(canRetry({ ...stop, label: 'Excellent', mark: 'brilliant' })).toBe(false);
  expect(canRetry({ ...stop, label: 'Blunder', by: 'opponent' })).toBe(false);
  expect(canRetry({ ...stop, label: 'Good', stop: false })).toBe(false);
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

test('the dots over the graph are the player’s own costly moves, as many of a colour as the report counts', () => {
  const moves = [
    move(1, 'e4', 'e2e4', START, 'you', { label: 'Blunder', mark: 'allowed_mate' }),
    move(2, 'e5', 'e7e5', AFTER_E4, 'opponent', { label: 'Blunder' }),
    move(3, 'Nf3', 'g1f3', AFTER_E5, 'you', { label: 'Inaccuracy' }),
  ];
  expect(costlyMoves(moves)).toEqual([{ ply: 1, grade: 'blunder' }, { ply: 3, grade: 'inaccuracy' }]);
  for (const grade of ['blunder', 'mistake', 'inaccuracy']) {
    expect(costlyMoves(moves).filter((one) => one.grade === grade)).toHaveLength(gradeCounts(moves).find((row) => row.grade === grade)!.you);
  }
});

describe('another try beside the best move', () => {
  const moves = [
    { ply: 1, by: 'them', label: 'Best', mark: null, san: 'e4', eval_cp: 130 },
    { ply: 2, by: 'you', label: 'Blunder', mark: null, san: 'b4', eval_cp: 600, comment: 'Lets them win a pawn.' },
    { ply: 3, by: 'them', label: 'Best', mark: null, san: 'd4', eval_cp: 130, comment: 'Takes back.' },
  ] as unknown as ReviewMove[];
  const tried = (eval_cp: number, label = 'Excellent', played = false) => ({ eval_cp, label, played }) as unknown as TriedMove;

  it('is level, with one score for both, when its own search came out as good or better', () => {
    expect(besideBest(moves, 3, tried(630))).toMatchObject({ level: true, eval_cp: 600 });
    expect(besideBest(moves, 3, tried(600))).toMatchObject({ level: true, eval_cp: 600 });
    // Black is better off with a lower score.
    expect(besideBest(moves, 2, tried(100))).toMatchObject({ level: true, eval_cp: 130 });
  });

  it('keeps its own score when it is worse, is the best move, or has nothing to be measured by', () => {
    expect(besideBest(moves, 3, tried(590))).toMatchObject({ level: false, eval_cp: 590 });
    expect(besideBest(moves, 2, tried(160))).toMatchObject({ level: false, eval_cp: 160 });
    expect(besideBest(moves, 3, tried(600, 'Best'))).toMatchObject({ level: false });
    expect(besideBest(moves, 3, tried(700, 'Blunder', true))).toMatchObject({ level: false, eval_cp: 700 });
    expect(besideBest(moves, 1, tried(40))).toMatchObject({ level: false, eval_cp: 40 });
  });

  it('says what the move from the game cost, and nothing when it was sound', () => {
    expect(whatItCost(moves[1]!)).toBe('In the game you played 1...b4. Lets them win a pawn.');
    expect(whatItCost(moves[2]!)).toBeNull();
  });
});
