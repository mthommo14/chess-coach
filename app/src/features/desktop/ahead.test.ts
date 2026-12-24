/** What is pointed at, has the focus or is pressed is read before it opens. */
import '../../../dev/fake-page';

import { api } from '@/api/client';

import { AHEAD_MS, followAhead } from './ahead';
import { readAhead } from './drive/data';
import { peek } from './resource';
import { setBoard } from './store/subjects';
import { workspace } from './store/workspace';

const read = jest.fn<void, [string]>();
let stop: () => void;
beforeEach(() => {
  jest.useFakeTimers();
  read.mockClear();
  document.body.innerHTML = '<button data-ahead="page:games"><b>Games</b></button><button data-ahead="game:g1"></button><i></i>';
  stop = followAhead(read);
});
afterEach(() => {
  stop();
  jest.useRealTimers();
});

const [games, game, nothing] = ['b', '[data-ahead="game:g1"]', 'i'];
/** The document of the tests has no events of a pointer of its own. */
const send = (type: string, on: string, pointerType = 'mouse') => document.querySelector(on)!.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType }));

test('the pointer has to rest on it for a moment', () => {
  send('pointerover', games);
  jest.advanceTimersByTime(AHEAD_MS - 1);
  send('pointerover', game);
  jest.advanceTimersByTime(AHEAD_MS - 1);
  expect(read).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(read.mock.calls).toEqual([['game:g1']]);
  // It is still there.
  send('pointerover', game);
  jest.advanceTimersByTime(AHEAD_MS);
  expect(read).toHaveBeenCalledTimes(1);
  send('pointerover', games);
  send('pointerover', nothing);
  jest.advanceTimersByTime(AHEAD_MS);
  expect(read).toHaveBeenCalledTimes(1);
});

test('a press counts at once, and a finger only then', () => {
  send('pointerover', games, 'touch');
  jest.advanceTimersByTime(AHEAD_MS);
  expect(read).not.toHaveBeenCalled();
  send('pointerdown', games, 'touch');
  expect(read.mock.calls).toEqual([['page:games']]);
  send('pointerdown', nothing);
  expect(read).toHaveBeenCalledTimes(1);
});

test('the keyboard counts where it stays', () => {
  document.querySelector<HTMLElement>(game)!.focus();
  jest.advanceTimersByTime(AHEAD_MS);
  expect(read.mock.calls).toEqual([['game:g1']]);
});

test('a page, a thread and a thing each lead to what they open with', async () => {
  const set = jest.spyOn(api, 'puzzleSet').mockResolvedValue({ id: 's1' } as never);
  const players = jest.spyOn(api, 'aiPlayers').mockResolvedValue({ players: [] } as never);
  const aiGames = jest.spyOn(api, 'aiGames').mockResolvedValue({ games: [] } as never);
  readAhead('page:ai');
  expect([players.mock.calls.length, aiGames.mock.calls.length]).toEqual([1, 1]);

  const { id } = workspace.active();
  readAhead(`thread:${id}`);
  expect(set).not.toHaveBeenCalled();
  workspace.change((board) => setBoard(board.id, 's1', 'Forks'));
  readAhead(`thread:${id}`);
  await jest.advanceTimersByTimeAsync(0);
  expect(set).toHaveBeenCalledWith('s1');
  expect(peek('set:s1')).toEqual({ id: 's1' });
  readAhead('set:s1');
  expect(set).toHaveBeenCalledTimes(1);
  readAhead('thread:gone');
  readAhead('nothing:x');
});

test('the menu leads to all that the page of puzzles waits for, with the set that only the list of them names', async () => {
  const none = new Promise<never>(() => undefined);
  for (const name of ['trainingOptions', 'brilliant', 'walks', 'lessons', 'path', 'encyclopedia', 'progress', 'aiGames', 'player', 'games'] as const) jest.spyOn(api, name).mockReturnValue(none);
  const [begun, starts] = [{ id: 's7', count: 10, attempted: 3, endless: false }, { kinds: {}, themes: {} }];
  jest.spyOn(api, 'puzzleSets').mockResolvedValue([{ ...begun, id: 's6', attempted: 10 }, begun] as never);
  jest.spyOn(api, 'trainingStarts').mockResolvedValue(starts);
  const set = jest.spyOn(api, 'puzzleSet').mockClear().mockResolvedValue({ id: 's7' } as never);
  readAhead('menu');
  readAhead('page:puzzles');
  await jest.advanceTimersByTimeAsync(0);
  expect(peek('starts:')).toBe(starts);
  expect(set.mock.calls).toEqual([['s7']]);
  expect(peek('set:s7')).toEqual({ id: 's7' });
});
