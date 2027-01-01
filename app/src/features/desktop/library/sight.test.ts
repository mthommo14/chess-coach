import { api } from '@/api/client';
import type { ProgressMistake } from '@/api/types';

import { bestOn } from '../board/onShow';
import { lookAt, visit } from '../drive/actions';
import { freeBoard, type Board } from '../store/model';
import { move } from '../store/moves';
import { workspace } from '../store/workspace';
import { hideToast } from '../toast';
import { newestSight } from './progress/sights';
import { showSight, type Sight } from './sight';

/** Something to show whose boards come when the test says so. */
function late(id: string) {
  let come: (boards: readonly Board[]) => void = () => undefined;
  const boards = new Promise<readonly Board[]>((done) => (come = done));
  const sight: Sight = { id, boards: () => boards };
  return { sight, come: () => come([freeBoard(`board of ${id}`)]) };
}
const always = () => true;
const onShow = () => workspace.get().look?.boards.map(({ id }) => id) ?? null;

afterAll(() => {
  workspace.keepNow();
  hideToast();
});

test('the boards of what was pointed at come beside the page when they are here', async () => {
  visit('encyclopedia', 'tactics');
  const fork = late('tactics/fork');
  const shown = showSight('encyclopedia', fork.sight, always);
  expect(onShow()).toBeNull();
  fork.come();
  expect(await shown).toBe(true);
  expect(onShow()).toEqual(['board of tactics/fork']);
});

test('an answer that comes late is dropped when the reader has gone on to another note of the same page', async () => {
  visit('encyclopedia', 'tactics');
  const before = onShow();
  const pin = late('tactics/pin');
  const shown = showSight('encyclopedia', pin.sight, always);
  // A note of words alone, which has no boards of its own to take their place.
  visit('encyclopedia', 'tactics/in-words');
  pin.come();
  expect(await shown).toBe(false);
  expect(onShow()).toEqual(before);
});

test.each(['lessons', 'puzzles', 'progress'] as const)('and the same on the page of %s', async (view) => {
  const before = onShow();
  visit(view);
  const first = late('first');
  const shown = showSight(view, first.sight, always);
  visit(view, 'one');
  first.come();
  expect(await shown).toBe(false);
  expect(onShow()).toEqual(before);
});

test('nor does it come when something else was pointed at, or the page was left', async () => {
  const before = onShow();
  visit('lessons');
  const one = late('one');
  const other = showSight('lessons', one.sight, () => false);
  one.come();
  expect(await other).toBe(false);
  const two = late('two');
  const left = showSight('lessons', two.sight, always);
  visit('games');
  two.come();
  expect(await left).toBe(false);
  expect(onShow()).toEqual(before);
});

describe('a page that is opened at its own address', () => {
  const opens = () => {
    visit('puzzles');
    lookAt([]);
    visit('progress', 'missed_mate');
  };
  const BEFORE = '7k/8/6K1/8/8/8/8/2Q5 w - - 0 1';
  const mistake = { pattern: 'missed_mate', title: 'Missed a forced mate', newest: { game_id: 'g1', ply: 3, fen: BEFORE } } as unknown as ProgressMistake;
  const position = () => workspace.get().look?.boards[0]?.line.start;

  test('shows the position of the mistake until the game is here', async () => {
    opens();
    const game = late('the game');
    const shown = showSight('progress', { ...newestSight(mistake)!, boards: game.sight.boards }, always);
    expect(position()).toBe(BEFORE);
    game.come();
    await shown;
    expect(onShow()).toEqual(['board of the game']);
  });

  test.each(['progress', 'puzzles'] as const)('draws no arrow of the best move on it, which is still to be found, beside the page of %s', (view) => {
    opens();
    visit(view);
    void showSight(view, { ...newestSight(mistake)!, boards: late('the game').sight.boards }, always);
    const board = workspace.onShow();
    const lines = [{ cp: 10_000, moves: [{ uci: 'c1c8', san: 'Qc8#' }] }];
    expect(bestOn(board, workspace.get().library, lines)).toEqual([]);
    expect(bestOn(move(board, 'c1h1', 0), workspace.get().library, lines)).toEqual(['c1c8']);
  });

  test('and keeps it when the game cannot be had', async () => {
    opens();
    jest.spyOn(api, 'game').mockRejectedValue(new Error('busy'));
    expect(await showSight('progress', newestSight(mistake)!, always)).toBe(false);
    expect(position()).toBe(BEFORE);
  });
});

test('the board of the page before stays until the new one is here, and goes when there is none', async () => {
  visit('lessons');
  const fork = late('fork');
  const shown = showSight('lessons', fork.sight, always);
  fork.come();
  await shown;
  visit('progress');
  const mistake = late('mistake');
  const next = showSight('progress', mistake.sight, always);
  expect(onShow()).toEqual(['board of fork']);
  mistake.come();
  await next;
  expect(onShow()).toEqual(['board of mistake']);
  visit('puzzles');
  expect(await showSight('puzzles', { id: 'none', boards: () => [] }, always)).toBe(false);
  expect(onShow()).toBeNull();
});
