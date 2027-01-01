/** What is told in the first thread when the games are ready, also where a part of it could not be read the first time. */
import { act } from 'react';

import { doing, draw, type Drawn } from '../../../../../dev/fake-page';

import { api, ApiError } from '@/api/client';
import type { Job, PlayerDetails, ProgressReport } from '@/api/types';

import { tell } from '../../drive/walks';
import { newThread } from '../../drive/actions';
import { followJob } from '../../jobs';
import { provide } from '../../resource';
import { workspace } from '../../store/workspace';
import { Reading } from './Reading';
import { COSTS, readingItem } from './told';

const PLAYER = { id: 'p1', site: 'chess.com', username: 'example_player', name: null, time_zone: 'UTC', since: null, games: 24, analysed_games: 24, fetched_at: null, job: null } as unknown as PlayerDetails;
const PROGRESS = {
  analysed_games: 24, games_needed: 20, time_class: 'rapid',
  mistakes: [{ pattern: 'left_piece_hanging', plain: 'leaving a piece where they can win it', count: 14, games: 9 }],
} as unknown as ProgressReport;
const BUSY = new ApiError('unavailable', 'The games are being put in order.', 503);

let drawn: Drawn;
beforeEach(() => {
  jest.useFakeTimers();
  // What a test does not answer is never answered.
  globalThis.fetch = () => new Promise(() => undefined);
  doing(() => newThread());
  doing(() => tell(workspace.active().id, [readingItem({ since: null, games: 24, asleep: false, today: '2027-01-01' }, 'Fetching your games', false)]));
});
afterEach(() => {
  drawn.end();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const told = () => workspace.active().chat.items.some(({ id }) => id === COSTS);
const pass = (seconds: number) => act(async () => void (await jest.advanceTimersByTimeAsync(seconds * 1000)));

test('what costs the player most is asked for again where it could not be read', async () => {
  const progress = jest.spyOn(api, 'progress').mockRejectedValueOnce(BUSY).mockResolvedValue(PROGRESS);
  jest.spyOn(api, 'player').mockResolvedValue(PLAYER);
  provide('player', PLAYER);
  drawn = draw(<Reading />);
  await pass(1);
  expect(progress).toHaveBeenCalledTimes(1);
  expect(told()).toBe(false);
  await pass(10);
  expect(told()).toBe(true);
  expect(workspace.active().choices!.options.map(({ label }) => label)).toEqual(['Give me puzzles on it', 'Show me the analysis']);
  // And then it is quiet.
  await pass(60);
  expect(progress).toHaveBeenCalledTimes(2);
});

test('the end of the work is noticed where the player could not be read at that moment', async () => {
  jest.spyOn(api, 'progress').mockResolvedValue(PROGRESS);
  const player = jest.spyOn(api, 'player').mockRejectedValueOnce(BUSY).mockResolvedValue(PLAYER);
  // Read while the last part went on. Nobody follows that work any more.
  provide('player', { ...PLAYER, analysed_games: 0, job: { kind: 'first', status: 'running' } as Job });
  drawn = draw(<Reading />);
  await pass(1);
  expect(told()).toBe(false);
  await pass(21);
  expect(told()).toBe(true);
  const asked = player.mock.calls.length;
  await pass(60);
  expect(player).toHaveBeenCalledTimes(asked);
});

test('it is told as soon as the mistakes of the twentieth game are named, and not from what is known before that', async () => {
  const going = (ready: number) => ({ id: 'j1', kind: 'first', status: 'running', step: 'Working out what went wrong', done: 0, total: 0, ready, ahead: null, asleep: false, game_id: null }) as unknown as Job;
  const games = jest.spyOn(api, 'games').mockResolvedValue({ games: [] } as never);
  const progress = jest.spyOn(api, 'progress').mockResolvedValue({ ...PROGRESS, mistakes: [] });
  jest.spyOn(api, 'player').mockResolvedValue({ ...PLAYER, job: going(14) });
  const job = jest.spyOn(api, 'job').mockResolvedValue(going(14));
  provide('player', { ...PLAYER, job: going(14) });
  drawn = draw(<Reading />);
  doing(() => followJob(going(14)));
  await pass(1);
  expect(games).toHaveBeenCalled();
  expect(told()).toBe(false);
  await pass(30);
  expect(told()).toBe(false);
  progress.mockResolvedValue(PROGRESS);
  job.mockResolvedValue(going(24));
  await pass(11);
  expect(told()).toBe(true);
});
