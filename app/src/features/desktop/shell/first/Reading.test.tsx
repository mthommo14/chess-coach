/** What is told in the first thread when the games are ready, also where a part of it could not be read the first time. */
import { act } from 'react';

import { doing, draw, type Drawn } from '../../../../../dev/fake-page';

import { api, ApiError } from '@/api/client';
import type { Job, PlayerDetails, ProgressReport } from '@/api/types';

import { choose } from '../../drive/actions';
import { tell } from '../../drive/walks';
import { followJob } from '../../jobs';
import { invalidate, provide } from '../../resource';
import { newWorkspace } from '../../store/threads';
import { workspace } from '../../store/workspace';
import { Reading } from './Reading';
import { COSTS, FEW, FOUND, noGamesItem, READING, readingItem } from './told';

const PLAYER = { id: 'p1', site: 'chess.com', username: 'example_player', name: null, time_zone: 'UTC', since: null, games: 24, analysed_games: 24, fetched_at: null, job: null } as unknown as PlayerDetails;
/** Too few games to see what goes wrong often, with more of them from before the chosen day. */
const FEW_GAMES = { ...PLAYER, since: '2026-12-01', games: 6, analysed_games: 6 };
const PROGRESS = {
  analysed_games: 24, games_needed: 20, time_class: 'rapid',
  mistakes: [{ pattern: 'left_piece_hanging', plain: 'leaving a piece where they can win it', count: 14, games: 9 }],
} as unknown as ProgressReport;
const LAST_GAME = { id: 'g1', analysed: true, opponent: 'sam_example', moments: [], moves: [] };
const BUSY = new ApiError('unavailable', 'The games are being put in order.', 503);

const jobOf = (set: Partial<Job>) => ({ id: 'j1', kind: 'first', status: 'running', step: null, done: 0, total: 0, ready: null, ahead: null, asleep: false, game_id: null, error: null, ...set }) as unknown as Job;

/** What goes on, as the server says it from now on. */
function goesOn(job: Job) {
  jest.spyOn(api, 'job').mockResolvedValue(job);
  doing(() => followJob(job));
}

const seen = (value: 'visible' | 'hidden') => Object.defineProperty(document, 'visibilityState', { configurable: true, value });

let drawn: Drawn;
beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2027-01-01T00:00:00Z') });
  // What a test does not answer is never answered.
  globalThis.fetch = () => new Promise(() => undefined);
  doing(() => workspace.update(() => newWorkspace('t', 'b', Date.now())));
  doing(() => tell(workspace.active().id, [readingItem({ since: null, games: 24, asleep: false, today: '2027-01-01' }, 'Fetching your games', false)]));
});
afterEach(() => {
  drawn.end();
  for (const kind of ['first', 'refresh'] as const) followJob(jobOf({ kind, status: 'done' }));
  seen('visible');
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const told = () => workspace.active().chat.items.some(({ id }) => id === COSTS);
const pass = (seconds: number) => act(async () => void (await jest.advanceTimersByTimeAsync(seconds * 1000)));
/** The thread in which the games are being read, whatever is open. */
const reading = () => workspace.thread('t')!;
const itemOf = (id: string) => reading().chat.items.find((item) => item.id === id);
const offered = () => reading().choices?.options.map(({ label }) => label) ?? [];
const press = (label: string) => doing(() => choose(reading().choices!.options.find((one) => one.label === label)!));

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
  const going = (ready: number) => jobOf({ step: 'Working out what went wrong', ready });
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

describe('what was told of their games', () => {
  const ALL = ['Show me that game', 'Give me a few puzzles', 'Bring in the last 12 months'];

  test.each([
    { what: 'the last game', games: [LAST_GAME], id: FOUND, offers: ALL },
    { what: 'only that there are too few', games: [], id: FEW, offers: ALL.slice(1) },
  ])('stays with its buttons after the account is unlinked: $what', async ({ games, id, offers }) => {
    jest.spyOn(api, 'progress').mockResolvedValue({ ...PROGRESS, analysed_games: 6 });
    jest.spyOn(api, 'player').mockResolvedValue(FEW_GAMES);
    jest.spyOn(api, 'games').mockResolvedValue({ games } as never);
    jest.spyOn(api, 'game').mockResolvedValue(LAST_GAME as never);
    provide('player', FEW_GAMES);
    drawn = draw(<Reading />);
    await pass(1);
    const { items } = reading().chat;
    expect(itemOf(id)).toBeDefined();
    expect(offered()).toEqual(offers);
    doing(() => provide('player', { ...FEW_GAMES, site: null, username: '', since: null, games: 0, analysed_games: 0 }));
    await pass(1);
    expect(reading().chat.items).toEqual(items);
    expect(offered()).toEqual(offers);
  });

  test('is said once where there are no games, also to who comes back and after they were looked for again', async () => {
    const none = { ...PLAYER, games: 0, analysed_games: 0 };
    jest.spyOn(api, 'player').mockResolvedValue(none);
    provide('player', none);
    drawn = draw(<Reading />);
    await pass(1);
    expect(itemOf(FOUND)).toMatchObject({ parts: noGamesItem().parts });
    press('Play a game with me');
    await pass(1);
    expect(offered()).toEqual([]);
    drawn.end();
    drawn = draw(<Reading />);
    await pass(1);
    expect(offered()).toEqual([]);
    goesOn(jobOf({}));
    await pass(1);
    expect(itemOf(READING)).toMatchObject({ status: 'streaming' });
    goesOn(jobOf({ status: 'done' }));
    await pass(1);
    expect(itemOf(READING)).toMatchObject({ status: 'done' });
    expect(offered()).toEqual([]);
  });

  test('stays on offer when the work stops after the first game, and when it is tried again', async () => {
    jest.spyOn(api, 'progress').mockResolvedValue({ ...PROGRESS, analysed_games: 1 });
    const player = jest.spyOn(api, 'player').mockResolvedValue(FEW_GAMES);
    jest.spyOn(api, 'games').mockResolvedValue({ games: [LAST_GAME] } as never);
    jest.spyOn(api, 'game').mockResolvedValue(LAST_GAME as never);
    provide('player', FEW_GAMES);
    goesOn(jobOf({ ready: 1 }));
    drawn = draw(<Reading />);
    await pass(1);
    expect(offered()).toEqual(ALL);
    player.mockResolvedValue({ ...FEW_GAMES, games: 7 });
    goesOn(jobOf({ ready: 1, status: 'failed', error: 'Chess.com did not answer.' }));
    await pass(1);
    expect(itemOf(READING)).toMatchObject({ parts: [{ text: 'Chess.com did not answer. The 7 games that came are here already.' }] });
    expect(offered()).toEqual([...ALL, 'Try again now']);
    jest.spyOn(api, 'startJob').mockResolvedValue(jobOf({ id: 'j2' }));
    press('Try again now');
    await pass(1);
    expect(offered()).toEqual(ALL);
  });
});

describe('the player is read again', () => {
  const refresh = jobOf({ kind: 'refresh' });

  test('at the end of a look for games, and not over and over while it goes on', async () => {
    jest.spyOn(api, 'progress').mockResolvedValue({ ...PROGRESS, analysed_games: 6 });
    jest.spyOn(api, 'games').mockResolvedValue({ games: [] } as never);
    const player = jest.spyOn(api, 'player').mockResolvedValue(FEW_GAMES);
    provide('player', { ...FEW_GAMES, job: refresh });
    goesOn(refresh);
    drawn = draw(<Reading />);
    await pass(60);
    expect(player).not.toHaveBeenCalled();
    goesOn({ ...refresh, status: 'done' });
    await pass(1);
    expect(itemOf(FEW)).toBeDefined();
  });

  test('during a look for games where that failed, until it is known', async () => {
    const player = jest.spyOn(api, 'player').mockRejectedValueOnce(BUSY).mockResolvedValue({ ...FEW_GAMES, job: refresh });
    provide('player', { ...FEW_GAMES, job: refresh });
    goesOn(refresh);
    drawn = draw(<Reading />);
    doing(() => invalidate('player'));
    await pass(1);
    expect(player).toHaveBeenCalledTimes(1);
    await pass(60);
    expect(player).toHaveBeenCalledTimes(2);
  });

  test('only while somebody sees the page, and so is what costs them most', async () => {
    const player = jest.spyOn(api, 'player').mockResolvedValue(PLAYER);
    const progress = jest.spyOn(api, 'progress').mockRejectedValueOnce(BUSY).mockResolvedValue(PROGRESS);
    seen('hidden');
    provide('player', { ...PLAYER, job: jobOf({}) });
    drawn = draw(<Reading />);
    await pass(60);
    expect(player).not.toHaveBeenCalled();
    seen('visible');
    await pass(10);
    expect(progress).toHaveBeenCalledTimes(1);
    seen('hidden');
    await pass(60);
    expect(progress).toHaveBeenCalledTimes(1);
    seen('visible');
    await pass(10);
    expect(told()).toBe(true);
  });
});
