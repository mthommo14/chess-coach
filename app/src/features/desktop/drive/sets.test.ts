/** What the server has to bring first opens by itself only for somebody who still waits for it. */
import { api, ApiError } from '@/api/client';
import type { GameReview, Job, PuzzleSet, PuzzleSetSummary } from '@/api/types';

import { focusBoard } from '../board/play/open';
import { START_FEN } from '../store/model';
import { engineMove, playFen } from '../store/play';
import { workspace } from '../store/workspace';
import { hideToast, toastNow } from '../toast';
import { choose, goThroughIt, newThread, openSet, playAgain, playOnBoard, playStockfish, visit } from './actions';
import { press } from '../coach/doing';
import { beginIn } from './begins';
import { openWhenMade } from './sets';

jest.mock('../motion', () => ({ reducedMotion: () => true }));
// It waits for a frame and then looks at the page, and there is none here.
jest.mock('../board/play/open', () => ({ ...jest.requireActual<object>('../board/play/open'), focusBoard: jest.fn() }));

const FORKS = { label: 'Puzzles', message: 'Puzzles', detail: null, start: null, begins: { kind: 'puzzles', request: { count: 5, source: 'mix' } } } as const;
const settled = async () => {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
};

let made: (id: string) => void;
const makesOne = () => jest.spyOn(api, 'makeTrainingSet').mockReturnValue(new Promise((resolve) => (made = (id) => resolve({ id, title: 'Forks' } as PuzzleSetSummary))));
beforeEach(() => {
  hideToast();
  makesOne();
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

test('whoever has gone back to another place of the same page stays there too', async () => {
  visit('progress', 'missed_mate');
  void openWhenMade(() => api.makeTrainingSet({ count: 5, source: 'mix' }), openSet);
  visit('progress', 'missed_check');
  made('set-3');
  await settled();
  expect(workspace.get()).toMatchObject({ library: 'progress', at: 'missed_check' });
  expect(toastNow()).toMatchObject({ text: 'Forks is ready', action: { label: 'Open' } });
  toastNow()!.action!.run();
  expect(workspace.get().library).toBeNull();
  expect(workspace.onShow().subject).toMatchObject({ kind: 'puzzles', id: 'set-3' });
});

describe('puzzles that come beside the board they were asked for on', () => {
  const FROM_GAME = { label: 'Puzzles', message: 'Puzzles', act: { kind: 'puzzles', game: 'g1' } } as unknown as Parameters<typeof press>[0];
  const answers = (uci: string) => workspace.change((board) => engineMove(board, playFen(board), uci, 3));
  const asks = () => {
    makesOne();
    newThread();
    playOnBoard('g1f3');
    press(FROM_GAME, {} as Element);
  };

  test('are on show for whoever waits for them, also when Stockfish has moved meanwhile', async () => {
    asks();
    answers('g8f6');
    made('set-4');
    await settled();
    expect(workspace.onShow().subject).toMatchObject({ kind: 'puzzles', id: 'set-4' });
    expect(toastNow()).toBeNull();
  });

  test('hang beside the game of whoever has gone on with it, who is told', async () => {
    asks();
    answers('g8f6');
    playOnBoard('d2d4');
    const { id } = workspace.onShow();
    made('set-5');
    await settled();
    expect(workspace.onShow().id).toBe(id);
    expect(toastNow()).toMatchObject({ text: 'Forks is ready', action: { label: 'Open' } });
    toastNow()!.action!.run();
    expect(workspace.active().boards.map((board) => board.id)).toContain(id);
    expect(workspace.onShow().subject).toMatchObject({ kind: 'puzzles', id: 'set-5' });
  });
});

test('a game that is over and comes late to be gone through does not take the place of the next one', async () => {
  const comes: (() => void)[] = [];
  const job = { id: 'j1', kind: 'game', game_id: 'k1', status: 'done', step: null, done: 1, total: 1, error: null, ready: 1 } as unknown as Job;
  jest.spyOn(api, 'keepGame').mockImplementation(() => new Promise((resolve) => comes.push(() => resolve({ id: `k${comes.length}`, job }))));
  const over = () => {
    newThread();
    playStockfish({ fen: '7k/8/6K1/8/8/8/8/3Q4 w - - 0 1', color: 'white' });
    playOnBoard('d1d8');
    void goThroughIt();
  };
  over();
  comes.at(-1)!();
  await settled();
  expect(workspace.onShow().subject.kind).toBe('game');
  expect(focusBoard).toHaveBeenCalledTimes(1);

  over();
  playAgain();
  const { id } = workspace.onShow();
  comes.at(-1)!();
  await settled();
  expect(workspace.onShow()).toMatchObject({ id, subject: { kind: 'play' }, line: { moves: [] } });
  expect(workspace.active().boards.map(({ subject }) => subject.kind)).toEqual(['play', 'game']);
  expect(focusBoard).toHaveBeenCalledTimes(1);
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

test('an offer that could not be begun is there again, beside the one that still stood', async () => {
  const look = { label: 'Yes, show me', message: 'Yes, show me.', detail: null, start: null, begins: { kind: 'game', id: 'g1', ply: 2 } } as const;
  const older = { label: 'Bring in the last 12 months', message: 'Bring in the last 12 months.', detail: null, start: null, begins: { kind: 'older', since: '2025-12-27' } } as const;
  const { id } = workspace.active();
  workspace.changeThread((thread) => ({ ...thread, choices: { prompt: null, options: [look, older] } }));
  jest.spyOn(api, 'game').mockRejectedValue(new ApiError('unavailable', 'No answer.', 503));
  choose(look);
  expect(workspace.thread(id)!.choices!.options).toEqual([older]);
  await settled();
  expect(workspace.thread(id)!.choices!.options).toEqual([look, older]);
});
