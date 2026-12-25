import { api } from '@/api/client';
import type { GameReview, GameSummary } from '@/api/types';

import { newThread, playOnBoard, visit } from '../../drive/actions';
import { invalidate } from '../../resource';
import { shownFen } from '../../store/line';
import { START_FEN } from '../../store/model';
import { canMove } from '../../store/moves';
import { stripOf } from '../../store/status';
import { workspace } from '../../store/workspace';
import { hideToast, toastNow } from '../../toast';
import { mistakeBoard, openById, openThere, plyOf } from './sights';

jest.mock('@/api/client', () => ({ api: { game: jest.fn() } }));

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

describe('a game that is opened from the page', () => {
  const settled = async () => {
    for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
  };
  let give: () => void;
  beforeEach(() => {
    invalidate('game:g1');
    jest.mocked(api.game).mockReturnValue(new Promise((resolve) => (give = () => resolve(review))));
    visit('progress');
  });
  afterEach(() => {
    workspace.keepNow();
    hideToast();
  });

  test.each([
    ['by its address', () => openById('g1', 6)],
    ['at a mistake', () => openThere(review as unknown as GameSummary, { title: 'Moved to a losing square' })],
  ])('%s is at its move for whoever waits, and pulls nobody back who has gone on', async (_, open) => {
    open();
    give();
    await settled();
    expect(workspace.onShow()).toMatchObject({ subject: { kind: 'game', id: 'g1' }, line: { cursor: 6 } });

    invalidate('game:g1');
    jest.mocked(api.game).mockReturnValue(new Promise((resolve) => (give = () => resolve(review))));
    visit('progress');
    open();
    newThread();
    playOnBoard('e2e4');
    const { active } = workspace.get();
    give();
    await settled();
    expect(workspace.get().active).toBe(active);
    expect(toastNow()).toMatchObject({ text: 'Your game against example_friend is ready' });
  });
});
