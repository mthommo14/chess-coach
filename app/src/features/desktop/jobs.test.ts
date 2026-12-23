import { api, ApiError } from '@/api/client';
import type { Job } from '@/api/types';

import { startJob } from './jobs';
import { invalidate } from './resource';

jest.mock('@/api/client', () => {
  const actual = jest.requireActual('@/api/client');
  return { ...actual, api: { startJob: jest.fn(), job: jest.fn() } };
});
jest.mock('./resource', () => ({ invalidate: jest.fn() }));
jest.mock('./toast', () => ({ showToast: jest.fn() }));

const job = (changes: Partial<Job>): Job =>
  ({ id: 'job_1', kind: 'refresh', status: 'running', step: null, done: 0, total: 0, error: null, game_id: null, ...changes }) as Job;
const start = api.startJob as jest.Mock;
const read = api.job as jest.Mock;

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('fetching new games puts every kept review out of date, for one of them may be analysed now', async () => {
  start.mockResolvedValue(job({}));
  read.mockResolvedValue(job({ status: 'done' }));
  await startJob({ kind: 'refresh' });
  await jest.advanceTimersByTimeAsync(2000);
  expect((invalidate as jest.Mock).mock.calls.flat()).toEqual(expect.arrayContaining(['games', 'game:', 'progress']));
});

test('analysing one game leaves the other reviews alone', async () => {
  start.mockResolvedValue(job({ kind: 'game', game_id: '5' }));
  read.mockResolvedValue(job({ kind: 'game', game_id: '5', status: 'done' }));
  await startJob({ kind: 'game', game: '5' });
  await jest.advanceTimersByTimeAsync(2000);
  const dropped = (invalidate as jest.Mock).mock.calls.flat();
  expect(dropped).toContain('game:5');
  expect(dropped).not.toContain('game:');
});

test('a job the server has forgotten is not waited for, and one it could not be asked about is', async () => {
  start.mockResolvedValue(job({}));
  read.mockRejectedValueOnce(new ApiError('unavailable', 'Down.', null)).mockRejectedValue(new ApiError('not_found', 'No job.', 404));
  await startJob({ kind: 'refresh' });
  await jest.advanceTimersByTimeAsync(60_000);
  expect(read).toHaveBeenCalledTimes(2);
});

test('a game is read again at each step of its analysis, for it is ready before its puzzles are', async () => {
  const at = (step: string) => job({ kind: 'game', game_id: '5', step });
  start.mockResolvedValue(at('Analysing it in full'));
  read.mockResolvedValueOnce(at('Analysing it in full')).mockResolvedValue(at('Checking new puzzles'));
  await startJob({ kind: 'game', game: '5' });
  await jest.advanceTimersByTimeAsync(1600);
  expect(invalidate).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1600);
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledWith('game:5');
});
