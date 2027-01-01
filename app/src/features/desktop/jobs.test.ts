import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { api, ApiError } from '@/api/client';
import type { Job } from '@/api/types';

import { followJob, lookQuietly, pollAfter, resumeJobs, startJob, useJobs } from './jobs';
import { invalidate } from './resource';
import { showToast } from './toast';

jest.mock('@/api/client', () => {
  const actual = jest.requireActual('@/api/client');
  return { ...actual, api: { startJob: jest.fn(), job: jest.fn(), jobs: jest.fn().mockResolvedValue([]) } };
});
jest.mock('./resource', () => ({ invalidate: jest.fn() }));
jest.mock('./toast', () => ({ showToast: jest.fn() }));

const job = (changes: Partial<Job>): Job =>
  ({ id: 'job_1', kind: 'refresh', status: 'running', step: null, done: 0, total: 0, error: null, game_id: null, ...changes }) as Job;
const start = api.startJob as jest.Mock;
const read = api.job as jest.Mock;
/** The jobs that a page shows. */
const listed = () => renderToStaticMarkup(createElement(() => useJobs().map(({ id }) => id).join(' '))).split(' ');

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.mocked(api.jobs).mockResolvedValue([]);
});
afterEach(() => jest.useRealTimers());

test('fetching new games puts every kept review out of date, for one of them may be analysed now', async () => {
  start.mockResolvedValue(job({}));
  read.mockResolvedValue(job({ status: 'done' }));
  await startJob({ kind: 'refresh' });
  await jest.advanceTimersByTimeAsync(2000);
  expect((invalidate as jest.Mock).mock.calls.flat()).toEqual(expect.arrayContaining(['games', 'game:', 'progress']));
});

test('a look for new games that nobody asked for says nothing, whatever comes of it', async () => {
  start.mockResolvedValue(job({ id: 'job_q' }));
  read.mockResolvedValue(job({ id: 'job_q', status: 'done' }));
  lookQuietly();
  await jest.advanceTimersByTimeAsync(2000);
  expect(invalidate).toHaveBeenCalledWith('games');
  expect(showToast).not.toHaveBeenCalled();
});

test.each([
  { ends: { status: 'done' } as const, says: 'Your games are up to date', stays: false },
  { ends: { status: 'failed', error: 'Chess.com does not answer.' } as const, says: null, stays: true },
])('but when the player asks for one while it goes on, they are told that it is $ends.status', async ({ ends, says, stays }) => {
  const id = `job_asked_${ends.status}`;
  start.mockResolvedValue(job({ id }));
  lookQuietly();
  await jest.advanceTimersByTimeAsync(0);
  await startJob({ kind: 'refresh' });
  read.mockResolvedValue(job({ id, ...ends }));
  await jest.advanceTimersByTimeAsync(2000);
  expect(jest.mocked(showToast).mock.calls.flat()).toEqual(says ? [says] : []);
  // One that failed stays in the list, from which the page tells of it and offers to try again.
  expect(listed().includes(id)).toBe(stays);
});

describe('a look for new games in turns', () => {
  const looking = (changes: Partial<Job>) => job({ id: 'job_t', status: 'queued', ready: null, ...changes });
  const dropped = () => {
    const names = (invalidate as jest.Mock).mock.calls.flat();
    jest.mocked(invalidate).mockClear();
    return names;
  };
  const next = async (answer: Partial<Job>, after: number) => {
    read.mockResolvedValueOnce(looking(answer));
    await jest.advanceTimersByTimeAsync(after);
    return dropped();
  };
  const PAGES = ['games', 'player', 'progress', 'game:'];

  test('has the pages read again after each of them, and says once that it is done', async () => {
    start.mockResolvedValue(looking({}));
    await startJob({ kind: 'refresh' });
    expect(await next({ status: 'running', done: 2, total: 3 }, 1500)).toEqual([]);
    expect(await next({ ready: 3 }, 1500)).toEqual(expect.arrayContaining(PAGES));
    expect(await next({ status: 'running', ready: 3, done: 4, total: 10 }, 10_000)).toEqual([]);
    expect(await next({ ready: 13 }, 10_000)).toEqual(expect.arrayContaining(PAGES));
    expect(showToast).not.toHaveBeenCalled();
    expect(await next({ status: 'done', ready: 20 }, 10_000)).toEqual(expect.arrayContaining(PAGES));
    expect(jest.mocked(showToast).mock.calls).toEqual([['Your games are up to date']]);
  });

  test('shows the games that came in also when none of them could be looked at', async () => {
    start.mockResolvedValue(looking({}));
    await startJob({ kind: 'refresh' });
    expect(await next({ ready: 0 }, 1500)).toEqual(expect.arrayContaining(PAGES));
    await next({ status: 'done', ready: 0 }, 10_000);
  });

  test('is quiet when nobody asked for it, also when a later one fails', async () => {
    start.mockResolvedValue(looking({}));
    lookQuietly();
    await jest.advanceTimersByTimeAsync(0);
    expect(await next({ ready: 3 }, 1500)).toEqual(expect.arrayContaining(PAGES));
    expect(await next({ status: 'failed', ready: 13, error: 'It stopped.' }, 10_000)).toEqual(expect.arrayContaining(PAGES));
    await jest.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('older games', () => {
  const OLDER = 'Your older games are here';
  const older = job({ id: 'job_older', status: 'queued' });
  const end = async (changes: Partial<Job>) => {
    read.mockImplementation((id: string) => Promise.resolve(job({ id, ...changes })));
    await jest.advanceTimersByTimeAsync(2000);
  };

  test('are said to be here also when they were asked for while a look for new ones was asked about', async () => {
    let answer: (look: Job) => void = () => undefined;
    start.mockResolvedValue(job({ id: 'job_look' }));
    read.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    lookQuietly();
    await jest.advanceTimersByTimeAsync(1500);
    followJob(older, OLDER);
    answer(job({ id: 'job_look' }));
    await end({ status: 'done' });
    expect(jest.mocked(showToast).mock.calls).toEqual([[OLDER]]);
  });

  test.each([['before', true], ['after', false]])('are still waited for when they were asked for %s new ones, and a look for those that failed stays in the list', async (_, before) => {
    if (before) followJob(older, OLDER);
    start.mockResolvedValue(job({ id: 'job_new' }));
    await startJob({ kind: 'refresh' });
    if (!before) followJob(older, OLDER);
    read.mockImplementation((id: string) => Promise.resolve(id === 'job_new' ? job({ id, status: 'failed', error: 'It stopped.' }) : older));
    await jest.advanceTimersByTimeAsync(2000);
    expect([...listed()].sort()).toEqual(['job_new', 'job_older']);
    await jest.advanceTimersByTimeAsync(3000);
    expect([...listed()].sort()).toEqual(['job_new', 'job_older']);
    // The page asks what goes on after each answer of the coach, and when somebody comes back to it.
    jest.mocked(api.jobs).mockResolvedValue([older]);
    resumeJobs();
    await jest.advanceTimersByTimeAsync(0);
    expect([...listed()].sort()).toEqual(['job_new', 'job_older']);
    jest.mocked(api.jobs).mockResolvedValue([]);
    await end({ status: 'done' });
    expect(jest.mocked(showToast).mock.calls).toEqual([[OLDER]]);
    expect(listed()).toEqual(['job_new']);
    start.mockResolvedValue(job({ id: 'job_again' }));
    await startJob({ kind: 'refresh' });
    expect(listed()).toEqual(['job_again']);
    await end({ status: 'done' });
  });

  test('are said to be here once, also when the same job is the answer to a look for new ones', async () => {
    followJob(older, OLDER);
    await end({ status: 'done' });
    start.mockResolvedValue(job({ id: 'job_older', status: 'done' }));
    await startJob({ kind: 'refresh' });
    expect(jest.mocked(showToast).mock.calls).toEqual([[OLDER], ['Your games are up to date']]);
  });
});

test('one that was done a moment ago is said to be done, and is not waited for', async () => {
  start.mockResolvedValue(job({ id: 'job_d', status: 'done' }));
  await startJob({ kind: 'refresh' });
  await jest.advanceTimersByTimeAsync(5000);
  expect(showToast).toHaveBeenCalledWith('Your games are up to date');
  expect(read).not.toHaveBeenCalled();
});

test('analysing one game leaves the other reviews alone', async () => {
  start.mockResolvedValue(job({ kind: 'game', game_id: '5' }));
  read.mockResolvedValue(job({ kind: 'game', game_id: '5', status: 'done' }));
  await startJob({ kind: 'game', game: '5' });
  await jest.advanceTimersByTimeAsync(2000);
  const dropped = (invalidate as jest.Mock).mock.calls.flat();
  expect(dropped).toContain('game:5');
  // How many were looked at, the moves worth a double exclamation mark and the puzzles come from it as well.
  expect(dropped).toEqual(expect.arrayContaining(['games', 'player', 'progress', 'brilliant', 'sets:training', 'path', 'strength']));
  expect(dropped).not.toContain('game:');
});

test('the labels that come after a game are followed without a word, and the open review is read again with them', async () => {
  const labels = (changes: Partial<Job>) => job({ id: 'job_l', kind: 'labels', game_id: '5', ready: null, ...changes });
  start.mockResolvedValue(job({ id: 'job_g', kind: 'game', game_id: '5' }));
  read.mockResolvedValueOnce(job({ id: 'job_g', kind: 'game', game_id: '5', status: 'done', ready: 1 }));
  jest.mocked(api.jobs).mockResolvedValue([labels({ status: 'queued' })]);
  await startJob({ kind: 'game', game: '5' });
  await jest.advanceTimersByTimeAsync(1000);
  expect(jest.mocked(showToast).mock.calls).toEqual([['Analysis ready']]);
  expect(listed()).toEqual(['']);
  const next = async (answer: Partial<Job>) => {
    jest.mocked(invalidate).mockClear();
    read.mockResolvedValueOnce(labels(answer));
    await jest.advanceTimersByTimeAsync(10_000);
    return jest.mocked(invalidate).mock.calls.flat();
  };
  expect(await next({})).toEqual([]);
  expect(await next({ ready: 7 })).toEqual(['game:']);
  expect(await next({ ready: 8, status: 'done' })).toEqual(['game:']);
  const asked = read.mock.calls.length;
  await jest.advanceTimersByTimeAsync(60_000);
  expect(read).toHaveBeenCalledTimes(asked);
  expect(showToast).toHaveBeenCalledTimes(1);
});

test('nobody is told of labels that could not be made', async () => {
  jest.mocked(api.jobs).mockResolvedValue([job({ id: 'job_l', kind: 'labels' })]);
  read.mockResolvedValue(job({ id: 'job_l', kind: 'labels', status: 'failed', error: 'Stockfish stopped.' }));
  resumeJobs();
  await jest.advanceTimersByTimeAsync(60_000);
  expect(read).toHaveBeenCalledTimes(1);
  expect(listed()).toEqual(['']);
  expect(showToast).not.toHaveBeenCalled();
});

test('a job the server has forgotten is not waited for, and one it could not be asked about is', async () => {
  start.mockResolvedValue(job({}));
  read.mockRejectedValueOnce(new ApiError('unavailable', 'Down.', null)).mockRejectedValue(new ApiError('not_found', 'No job.', 404));
  await startJob({ kind: 'refresh' });
  await jest.advanceTimersByTimeAsync(60_000);
  expect(read).toHaveBeenCalledTimes(2);
});

describe('one game', () => {
  const at = (changes: Partial<Job>) => job({ kind: 'game', game_id: '5', step: 'Stockfish is looking at the moves', total: 40, ready: null, ...changes });
  const dropped = () => (invalidate as jest.Mock).mock.calls.flat();
  const toast = showToast as jest.Mock;
  const poll = () => jest.advanceTimersByTimeAsync(1000);

  test('is read again as Stockfish gets on, and nothing else is', async () => {
    start.mockResolvedValue(at({ done: 0 }));
    read.mockResolvedValueOnce(at({ done: 0 })).mockResolvedValueOnce(at({ done: 7 })).mockResolvedValue(at({ status: 'done', ready: 1 }));
    await startJob({ kind: 'game', game: '5' });
    await poll();
    expect(invalidate).not.toHaveBeenCalled();
    await poll();
    expect(dropped()).toEqual(['game:5']);
    await poll();
    expect(toast).toHaveBeenCalledTimes(1);
  });

  test('is said to be ready once, when its whole review is there and its puzzles are still to come', async () => {
    start.mockResolvedValue(at({ done: 39 }));
    read.mockResolvedValueOnce(at({ step: 'Working out what went wrong', total: 0, ready: 1 })).mockResolvedValue(at({ status: 'done', ready: 1 }));
    await startJob({ kind: 'game', game: '5' }, 'Alex against Sam');
    await poll();
    expect(toast.mock.calls).toEqual([['Analysis ready: Alex against Sam']]);
    expect(dropped()).toEqual(expect.arrayContaining(['games', 'progress', 'game:5']));
    jest.mocked(invalidate).mockClear();
    await poll();
    // The puzzles came after it.
    expect(dropped()).toEqual(expect.arrayContaining(['games', 'game:5']));
    expect(toast).toHaveBeenCalledTimes(1);
  });

  test('that could not be looked at is read again, for what was found of it is gone', async () => {
    start.mockResolvedValue(at({ done: 7 }));
    read.mockResolvedValue(at({ done: 7, status: 'failed', error: 'Stockfish stopped.' }));
    await startJob({ kind: 'game', game: '5' });
    await poll();
    expect(dropped()).toEqual(['game:5']);
    expect(toast).not.toHaveBeenCalled();
  });
});

test('a game is read again at each step of its analysis, for it is ready before its puzzles are', async () => {
  const at = (step: string) => job({ kind: 'game', game_id: '5', step });
  start.mockResolvedValue(at('Analysing it in full'));
  read.mockResolvedValueOnce(at('Analysing it in full')).mockResolvedValue(at('Checking new puzzles'));
  await startJob({ kind: 'game', game: '5' });
  await jest.advanceTimersByTimeAsync(1100);
  expect(invalidate).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1000);
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledWith('game:5');
});

describe('how often it is asked', () => {
  const waiting = { kind: 'first', ready: null, ahead: null, asleep: false } as const;

  test('slows down once the first turn of a look for new games is over', () => {
    expect(pollAfter({ ...waiting, kind: 'refresh' })).toBeLessThan(2000);
    expect(pollAfter({ ...waiting, kind: 'refresh', ready: 13 })).toBe(10_000);
    expect(pollAfter({ ...waiting, kind: 'refresh', ready: 13, ahead: 2 })).toBe(10_000);
  });

  test('slows down once the first game of a new player is there, and while nothing can go on', () => {
    expect(pollAfter(waiting)).toBeLessThan(2000);
    expect(pollAfter({ ...waiting, ahead: 3 })).toBeGreaterThan(pollAfter(waiting));
    expect(pollAfter({ ...waiting, ready: 1 })).toBe(10_000);
    expect(pollAfter({ ...waiting, asleep: true })).toBe(30_000);
    // Somebody watches one game being looked at, moment by moment, and it is ready before its puzzles are.
    expect(pollAfter({ ...waiting, kind: 'game', ready: 1 })).toBe(1000);
  });

  /** A page of its own that can be hidden and looked at again, with its jobs and what it asks. */
  async function onPage(run: (page: { readonly set: (state: 'visible' | 'hidden') => void; readonly jobs: typeof import('./jobs'); readonly server: Record<'startJob' | 'job' | 'jobs', jest.Mock>; readonly toast: jest.Mock }) => Promise<void>) {
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const own = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = page;
    const set = (state: 'visible' | 'hidden') => {
      page.visibilityState = state;
      page.dispatchEvent(new Event('visibilitychange'));
    };
    await jest.isolateModulesAsync(() =>
      run({
        set,
        jobs: jest.requireActual('./jobs'),
        server: jest.requireMock('@/api/client').api,
        toast: jest.requireMock('./toast').showToast,
      }),
    );
    (globalThis as { document?: unknown }).document = own;
  }

  test('is never while the page is hidden, and at once when it is seen again', () =>
    onPage(async ({ set, jobs, server }) => {
      server.startJob.mockResolvedValue(job({}));
      server.job.mockResolvedValue(job({}));
      await jobs.startJob({ kind: 'refresh' });
      set('hidden');
      await jest.advanceTimersByTimeAsync(60_000);
      expect(server.job).not.toHaveBeenCalled();
      set('visible');
      await jest.advanceTimersByTimeAsync(1);
      expect(server.job).toHaveBeenCalledTimes(1);
    }));

  test.each(['the player', 'the coach'])('is a second after %s started a game, also while the labels of others are waited for', (who) =>
    onPage(async ({ jobs, server }) => {
      const labels = job({ id: 'job_l', kind: 'labels' });
      const started = job({ id: 'job_g', kind: 'game', game_id: '6' });
      server.jobs.mockResolvedValue([labels]);
      server.job.mockImplementation((id: string) => Promise.resolve(id === 'job_l' ? labels : started));
      jobs.resumeJobs();
      await jest.advanceTimersByTimeAsync(2000);
      server.startJob.mockResolvedValue(started);
      server.jobs.mockResolvedValue([labels, started]);
      if (who === 'the player') await jobs.startJob({ kind: 'game', game: '6' });
      else jobs.resumeJobs();
      await jest.advanceTimersByTimeAsync(500);
      // The page asks what goes on after each answer of the coach, and waits no longer for that.
      jobs.resumeJobs();
      await jest.advanceTimersByTimeAsync(499);
      expect(server.job).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      expect(server.job).toHaveBeenCalledWith('job_g');
    }));

  const look = job({ status: 'done' });
  const game = job({ kind: 'game', game_id: '5', ready: 1 });
  test.each([
    { what: 'a look that nobody asked for says nothing', now: look, quiet: true, says: [] },
    { what: 'one that somebody asked for is told once', now: look, quiet: false, says: ['Your games are up to date'] },
    { what: 'a game whose puzzles are still to come is told once', now: game, quiet: false, says: ['Analysis ready'] },
  ])('is twice when somebody comes back before the first answer is here, and $what', ({ now, quiet, says }) =>
    onPage(async ({ set, jobs, server, toast }) => {
      const answers: ((now: Job) => void)[] = [];
      server.startJob.mockResolvedValue({ ...now, status: 'running', ready: null });
      server.job.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
      if (quiet) jobs.lookQuietly();
      else await jobs.startJob({ kind: 'refresh' });
      await jest.advanceTimersByTimeAsync(1500);
      set('hidden');
      set('visible');
      await jest.advanceTimersByTimeAsync(1);
      expect(answers).toHaveLength(2);
      for (const answer of answers) answer(now);
      await jest.advanceTimersByTimeAsync(1);
      expect(toast.mock.calls.flat()).toEqual(says);
    }));

  test('is beside the question what goes on at all, and the news is told by the answer that is first', () =>
    onPage(async ({ set, jobs, server, toast }) => {
      server.startJob.mockResolvedValue({ ...game, ready: null });
      server.jobs.mockResolvedValue([game]);
      server.job.mockReturnValue(new Promise((resolve) => setTimeout(resolve, 200, game)));
      await jobs.startJob({ kind: 'game', game: '5' });
      set('visible');
      jobs.resumeJobs();
      await jest.advanceTimersByTimeAsync(100);
      expect(toast.mock.calls.flat()).toEqual(['Analysis ready']);
      await jest.advanceTimersByTimeAsync(200);
      expect(toast).toHaveBeenCalledTimes(1);
    }));
});
