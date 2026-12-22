import type { GameReview, ReviewMoment, ReviewMove } from '@/api/types';

import { lineAfter, momentPlace, momentText, nextMomentPly, openingPly, playPly, positionName, positions, sanSquares, START } from './reviewModel';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const move = (ply: number, san: string, uci: string, fen: string, by: 'you' | 'opponent', puzzles: string[] = []): ReviewMove => ({
  ply, san, uci, fen_before: fen, label: 'Best', by, eval_cp: 20, win: 52, best: san, clock_s: 590, spent_s: 2, puzzles,
});
const moment = (ply: number, by: 'you' | 'opponent', before: number, after: number): ReviewMoment => ({
  ply, move: '7.Bxg8', by, label: 'Blunder', fen: START, their_last_move: null, win_before: before, win_after: after,
  best_move: 'Nd5#', best_line: 'Nd5#', clock_s: null, spent_s: null, pattern: null, contexts: [],
});
const MOVES = [
  move(1, 'e4', 'e2e4', START, 'you'),
  move(2, 'e5', 'e7e5', AFTER_E4, 'opponent'),
  move(3, 'Nf3', 'g1f3', AFTER_E5, 'you', ['p1']),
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

test('a review opens before the costliest decision of the player', () => {
  const moments = [moment(4, 'opponent', 99, 1), moment(7, 'you', 60, 45), moment(13, 'you', 97, 38)];
  expect(openingPly({ ...review, moments })).toBe(12);
  expect(openingPly({ ...review, moments: [moment(4, 'opponent', 80, 40)] })).toBe(3);
  expect(openingPly(review)).toBe(0);
});

test('a moment is told from its numbers, without the answer', () => {
  const text = momentText(moment(13, 'you', 97.2, 38));
  expect(text).toBe('You played 7.Bxg8, a blunder. Your win chance went from 97% to 38%.');
  expect(text).not.toContain('Nd5');
});

test('a missed mate is named, for the side that had it', () => {
  const black = { ...moment(84, 'you', 100, 2), fen: AFTER_E4, move: '42...Qe4' };
  expect(momentText(black, -9995)).toBe('You played 42...Qe4 and missed mate in 5. Your win chance went from 100% to 2%.');
  expect(momentText(black, 9995)).toContain('a blunder');
  expect(momentText(black, -500)).toContain('a blunder');
});

test('a moment says which position it is about', () => {
  expect(momentPlace({ ...moment(2, 'you', 60, 45), fen: AFTER_E4, their_last_move: '1.e4' })).toBe('After 1.e4 · Black to move');
  expect(momentPlace(moment(1, 'you', 60, 45))).toBe('At the start · White to move');
});

test('the rest of the best line wraps between moves', () => {
  const line = (best_line: string | null) => lineAfter({ ...moment(1, 'you', 60, 45), best_line });
  expect(line('42...Kxf2 43. Bg3+ Kxg3 44. Qe2')).toEqual(['43.Bg3+ Kxg3', '44.Qe2']);
  expect(line('9. Nbd2 Rg8 10. Qa4')).toEqual(['9...Rg8', '10.Qa4']);
  expect(line('Nd5#')).toEqual([]);
  expect(line(null)).toEqual([]);
});

test('playing on starts at the player’s next move', () => {
  expect(playPly(review, 0)).toBe(1);
  expect(playPly(review, 1)).toBe(3);
  expect(playPly(review, 3)).toBeNull();
});

test('key moments are visited in order and start again after the last', () => {
  const moments = [moment(4, 'opponent', 99, 1), moment(7, 'you', 60, 45)];
  expect(nextMomentPly({ ...review, moments }, 0)).toBe(3);
  expect(nextMomentPly({ ...review, moments }, 3)).toBe(6);
  expect(nextMomentPly({ ...review, moments }, 6)).toBe(3);
  expect(nextMomentPly(review, 0)).toBeNull();
});

test('a position is named after the move that led to it', () => {
  expect(positionName(review, 0)).toBe('Start');
  expect(positionName(review, 2)).toBe('1...e5');
});

test('a move in SAN becomes squares, or nothing when it cannot be read', () => {
  expect(sanSquares(START, 'Nf3')).toEqual({ from: 'g1', to: 'f3' });
  expect(sanSquares(START, 'Nd5')).toBeNull();
  expect(sanSquares(START, null)).toBeNull();
});
