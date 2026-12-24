/** A set that is made on a press opens by itself only for somebody who still waits for it. */
import { api } from '@/api/client';
import type { PuzzleSet, PuzzleSetSummary } from '@/api/types';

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
