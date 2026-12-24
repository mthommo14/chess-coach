import type { GameReview } from '@/api/types';

import { shownFen } from '../../store/line';
import { START_FEN } from '../../store/model';
import { canMove } from '../../store/moves';
import { stripOf } from '../../store/status';
import { mistakeBoard, plyOf } from './sights';

jest.mock('@/api/client', () => ({ api: {} }));

/** 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4, and Black's third move is the mistake. */
const review = {
  id: 'g1',
  opponent: 'example_friend',
  color: 'black',
  time_class: 'rapid',
  outcome: 'lost',
  ended_at: '2026-12-19T10:00:00Z',
  analysed: true,
  start_fen: START_FEN,
  line: [],
  moves: [
    ['e2e4', 'e4'], ['e7e5', 'e5'], ['g1f3', 'Nf3'], ['b8c6', 'Nc6'], ['f1c4', 'Bc4'], ['c6d4', 'Nd4'],
  ].map(([uci, san], index) => ({ ply: index + 1, uci, san, win: 50, eval_cp: 30, label: 'Best', mark: null, stop: false })),
  moments: [
    // The server writes the title of the mistake there (moment() in engine/src/chess_coach/review.py).
    { ply: 5, by: 'opponent', pattern: 'Moved to a losing square' },
    { ply: 6, by: 'you', pattern: 'Moved to a losing square' },
  ],
} as unknown as GameReview;

test('the move of a game is the player’s own', () => {
  expect(plyOf(review, { title: 'Moved to a losing square' })).toBe(6);
  expect(plyOf(review, { title: 'Missed a forced mate' })).toBeNull();
});

test('the board stands before the mistake, asks for a better move and takes one', () => {
  const board = mistakeBoard('b', review, 6);
  expect(shownFen(board)).toBe('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3');
  expect(stripOf(board)).toMatchObject({ left: 'Black to play', right: { says: 'Against example_friend, move 3' } });
  expect(board).toMatchObject({ name: 'Where it happened', from: 'progress', orientation: 'black', retry: 6 });
  expect(canMove(board)).toBe(true);
});
