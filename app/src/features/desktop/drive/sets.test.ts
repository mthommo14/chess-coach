/** What the server has to bring first opens by itself only for somebody who still waits for it. */
import { api } from '@/api/client';
import type { GameReview, PuzzleSet, PuzzleSetSummary } from '@/api/types';

import { START_FEN } from '../store/model';
import { workspace } from '../store/workspace';
import { hideToast, toastNow } from '../toast';
import { newThread, playOnBoard } from './actions';
import { beginIn } from './begins';

jest.mock('../motion', () => ({ reducedMotion: () => true }));

const FORKS = { label: 'Puzzles', message: 'Puzzles', detail: null, start: null, begins: { kind: 'puzzles', request: { count: 5, source: 'mix' } } } as const;
const settled = async () => {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
};

let made: (id: string) => void;
beforeEach(() => {
  hideToast();
  jest.spyOn(api, 'makeTrainingSet').mockReturnValue(new Promise((resolve) => (made = (id) => resolve({ id, title: 'Forks' } as PuzzleSetSummary))));
  jest.spyOn(api, 'puzzleSet').mockImplementation(async (id) => ({ id, title: 'Forks', puzzles: [] }) as unknown as PuzzleSet);
  newThread();
  playOnBoard('e2e4');
  void beginIn(workspace.active().id, FORKS, null);
});
afterAll(() => {
  workspace.keepNow();
  hideToast();
});

test('it opens for whoever waits for it', async () => {
  made('set-1');
  await settled();
  expect(workspace.onShow().subject).toMatchObject({ kind: 'puzzles', id: 'set-1' });
  expect(toastNow()).toBeNull();
});

test('whoever has gone somewhere else is told that it is ready, and goes on there', async () => {
  newThread();
  playOnBoard('d2d4');
  const { active } = workspace.get();
  made('set-2');
  await settled();
  expect(workspace.get().active).toBe(active);
  expect(toastNow()).toMatchObject({ text: 'Forks is ready', action: { label: 'Open' } });
  toastNow()!.action!.run();
  expect(workspace.onShow().subject).toMatchObject({ kind: 'puzzles', id: 'set-2' });
});

test('a game that the server is slow to give pulls nobody back either', async () => {
  let give!: (game: GameReview) => void;
  jest.spyOn(api, 'game').mockReturnValue(new Promise((resolve) => (give = resolve)));
  void beginIn(workspace.active().id, { ...FORKS, begins: { kind: 'game', id: 'g1', ply: 2 } }, null);
  newThread();
  playOnBoard('d2d4');
  const { active } = workspace.get();
  const moves = ['e2e4', 'e7e5', 'g1f3'].map((uci) => ({ uci }));
  give({ id: 'g1', color: 'white', outcome: 'lost', opponent: 'example_friend', ended_at: null, players: null, start_fen: START_FEN, line: moves, moves: [], moments: [] } as unknown as GameReview);
  await settled();
  expect(workspace.get().active).toBe(active);
  expect(toastNow()).toMatchObject({ text: 'Your game against example_friend is ready', action: { label: 'Open' } });
  toastNow()!.action!.run();
  expect(workspace.onShow()).toMatchObject({ subject: { kind: 'game', id: 'g1' }, line: { cursor: 2 } });
});
