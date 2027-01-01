import AsyncStorage from '@react-native-async-storage/async-storage';

import { api, ApiError } from '@/api/client';
import { becomePlayer } from '@/api/player';
import { heard, missed } from '@/api/server';
import type { AttemptRequest } from '@/api/types';

import { allAttemptsGoUp, attemptsWaiting, flushAttempts, onFull, onGone, settleAttempts, submitAttempt, submitDrill } from './attemptQueue';

jest.mock('@/api/client', () => {
  const actual = jest.requireActual('@/api/client');
  return { ...actual, api: { postAttempt: jest.fn(), postLessonProgress: jest.fn() } };
});

const postAttempt = api.postAttempt as jest.Mock;
const postLessonProgress = api.postLessonProgress as jest.Mock;
const KEY = 'chess-coach.pending-attempts.v1';

function attempt(puzzleId: string): AttemptRequest {
  return { set_id: 'set_1', puzzle_id: puzzleId, result: 'solved', first_try: true, mistakes: 0, hints: 0, ms: 1000 };
}

async function queued(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(KEY);
  return raw ? (JSON.parse(raw) as { attempt: AttemptRequest }[]).map((item) => item.attempt.puzzle_id) : [];
}

beforeEach(async () => {
  await AsyncStorage.clear();
  postAttempt.mockReset();
});

describe('attempt queue', () => {
  it('sends an attempt and keeps nothing', async () => {
    postAttempt.mockResolvedValue({ ok: true });
    await submitAttempt(attempt('p1'));
    expect(postAttempt).toHaveBeenCalledWith({ ...attempt('p1'), id: expect.stringMatching(/^att_/) }, null);
    expect(await queued()).toEqual([]);
  });

  it('sends an attempt again under the same id, so the backend counts it once', async () => {
    postAttempt.mockRejectedValueOnce(new ApiError('unavailable', 'Down.', null)).mockResolvedValue({ ok: true });
    await submitAttempt(attempt('p1'));
    await submitAttempt(attempt('p2'));
    const [first, again, other] = postAttempt.mock.calls.map(([sent]) => sent.id);
    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });

  it('sends an attempt that two windows finish under the id it has in both', async () => {
    postAttempt.mockResolvedValue({ ok: true });
    await submitAttempt({ ...attempt('p1'), id: 'att_p1_5' });
    await submitAttempt({ ...attempt('p1'), id: 'att_p1_5' });
    expect(postAttempt.mock.calls.map(([sent]) => sent.id)).toEqual(['att_p1_5', 'att_p1_5']);
  });

  it('has sent an attempt that was only just made before what hangs on it is asked', async () => {
    postAttempt.mockResolvedValue({ ok: true });
    const sent = submitAttempt(attempt('p1'));
    await settleAttempts();
    expect(postAttempt).toHaveBeenCalledTimes(1);
    await sent;
  });

  it('sends an attempt the device could not keep', async () => {
    const setItem = jest.mocked(AsyncStorage.setItem);
    const keep = setItem.getMockImplementation()!;
    setItem.mockRejectedValue(new Error('Storage is full.'));
    postAttempt.mockRejectedValueOnce(new ApiError('unavailable', 'Down.', null)).mockResolvedValue({ ok: true });
    await submitAttempt(attempt('p1'));
    await submitAttempt(attempt('p2'));
    setItem.mockImplementation(keep);
    expect(postAttempt.mock.calls.map(([sent]) => sent.puzzle_id)).toEqual(['p1', 'p1', 'p2']);
    await flushAttempts();
    expect(postAttempt).toHaveBeenCalledTimes(3);
  });

  it('keeps attempts while the backend is unreachable and sends them later', async () => {
    postAttempt.mockRejectedValue(new ApiError('unavailable', 'Down.', null));
    await submitAttempt(attempt('p1'));
    expect(await queued()).toEqual(['p1']);
    postAttempt.mockResolvedValue({ ok: true });
    await flushAttempts();
    expect(await queued()).toEqual([]);
  });

  it('keeps a drill result the same way', async () => {
    const drill = { lesson_id: 'lesson_1', line_id: 'main', mistakes: 1, completed: true as const };
    postLessonProgress.mockRejectedValueOnce(new ApiError('unavailable', 'Down.', null)).mockResolvedValue({ ok: true });
    await submitDrill(drill);
    expect(JSON.parse((await AsyncStorage.getItem(KEY))!)).toMatchObject([{ drill }]);
    await flushAttempts();
    expect(postLessonProgress).toHaveBeenLastCalledWith({ ...drill, id: expect.stringMatching(/^att_/) }, null);
    expect(postAttempt).not.toHaveBeenCalled();
    expect(JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]')).toEqual([]);
  });

  it.each([{ not: 'a list' }, 'text', 7])('takes a queue that cannot be read for an empty one: %j', async (stored) => {
    postAttempt.mockResolvedValue({ ok: true });
    await AsyncStorage.setItem(KEY, JSON.stringify(stored));
    await submitAttempt(attempt('p1'));
    expect(postAttempt).toHaveBeenCalledTimes(1);
    expect(await queued()).toEqual([]);
  });

  it('sends the results that are whole when one beside them is not', async () => {
    postAttempt.mockResolvedValue({ ok: true });
    const whole = { id: 'q1', attempt: attempt('p1') };
    await AsyncStorage.setItem(KEY, JSON.stringify([null, 'text', { attempt: attempt('p0') }, { id: 'q0' }, { id: 'q2', attempt: { puzzle_id: 'p2' } }, whole]));
    await flushAttempts();
    expect(postAttempt.mock.calls).toEqual([[{ ...attempt('p1'), id: 'q1' }, null]]);
    expect(await queued()).toEqual([]);
  });

  it('drops attempts the backend refuses for good, such as a set that no longer exists', async () => {
    postAttempt
      .mockRejectedValueOnce(new ApiError('not_found', 'Puzzle set set_1 does not exist.', 404))
      .mockRejectedValueOnce(new ApiError('bad_request', 'Puzzle p2 is not in set set_1.', 400))
      .mockRejectedValueOnce(new ApiError('internal', 'Something went wrong on the server.', 500));
    await AsyncStorage.setItem(
      KEY,
      JSON.stringify(['p1', 'p2', 'p3'].map((id, index) => ({ id: `q${index}`, attempt: attempt(id) }))),
    );
    await flushAttempts();
    expect(await queued()).toEqual(['p3']);
  });

  it('sends a result once when there is no room for it, and says so once until there is room again', async () => {
    const told: string[] = [];
    const leave = onFull((says) => told.push(says));
    const full = new ApiError('full', 'This cannot be kept.', 413);
    postAttempt.mockRejectedValueOnce(full).mockRejectedValueOnce(full);
    await submitAttempt(attempt('p1'));
    await submitAttempt(attempt('p2'));
    await flushAttempts();
    expect(postAttempt.mock.calls.map(([sent]) => sent.puzzle_id)).toEqual(['p1', 'p2']);
    expect(await queued()).toEqual([]);
    expect(told).toEqual(['This cannot be kept.']);
    postAttempt.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(full);
    await submitAttempt(attempt('p3'));
    await submitAttempt(attempt('p4'));
    expect(told).toHaveLength(2);
    leave();
  });

  it('tells that there is no room when somebody is there to hear it', async () => {
    const page = { visibilityState: 'hidden' };
    const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { value: page, configurable: true });
    const told: string[] = [];
    const leave = onFull((says) => told.push(says));
    postAttempt.mockResolvedValueOnce({ ok: true }).mockRejectedValue(new ApiError('full', 'This cannot be kept.', 413));
    await submitAttempt(attempt('p1'));
    await submitAttempt(attempt('p2'));
    const whileHidden = [...told];
    page.visibilityState = 'visible';
    await submitAttempt(attempt('p3'));
    leave();
    if (before) Object.defineProperty(globalThis, 'document', before);
    else Reflect.deleteProperty(globalThis, 'document');
    expect([whileHidden, told]).toEqual([[], ['This cannot be kept.']]);
  });
});

describe('several results that wait', () => {
  const sent = () => postAttempt.mock.calls.map(([{ puzzle_id: puzzle }]) => puzzle);
  const nobody = new ApiError('unavailable', 'Down.', null);
  beforeEach(() => AsyncStorage.setItem(KEY, JSON.stringify(['p1', 'p2', 'p3'].map((id) => ({ id, attempt: attempt(id) })))));
  afterEach(() => heard(null));

  it('wait on in their order after the first that reached nobody, and are not tried', async () => {
    postAttempt.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(nobody);
    await submitAttempt(attempt('p4'));
    expect(sent()).toEqual(['p1', 'p2']);
    expect(await queued()).toEqual(['p2', 'p3', 'p4']);
    postAttempt.mockReset().mockResolvedValue({ ok: true });
    await flushAttempts();
    expect(sent()).toEqual(['p2', 'p3', 'p4']);
    expect(await queued()).toEqual([]);
  });

  it('are not tried either when only something in between has answered', async () => {
    postAttempt.mockImplementation(async () => {
      missed();
      throw new ApiError('unavailable', 'Down.', 502);
    });
    await flushAttempts();
    expect(sent()).toEqual(['p1']);
    expect(await queued()).toEqual(['p1', 'p2', 'p3']);
  });

  it('are tried when the backend itself could not take the one before them', async () => {
    postAttempt.mockRejectedValueOnce(new ApiError('unavailable', 'The data is being refreshed.', 503)).mockRejectedValueOnce(new ApiError('internal', 'Something broke.', 500)).mockResolvedValue({ ok: true });
    await flushAttempts();
    expect(sent()).toEqual(['p1', 'p2', 'p3']);
    expect(await queued()).toEqual(['p1', 'p2']);
  });

  it('are told of once when they have gone, whoever sent them, and not when none has', async () => {
    const tell = jest.fn();
    const leave = onGone(tell);
    postAttempt.mockRejectedValueOnce(nobody).mockResolvedValue({ ok: true });
    await flushAttempts();
    expect(tell).not.toHaveBeenCalled();
    await settleAttempts();
    expect([tell.mock.calls.length, await queued()]).toEqual([1, []]);
    await settleAttempts();
    expect(tell).toHaveBeenCalledTimes(1);
    postLessonProgress.mockResolvedValue({ ok: true });
    await submitDrill({ lesson_id: 'lesson_1', line_id: 'main', mistakes: 0, completed: true });
    expect(tell).toHaveBeenCalledTimes(2);
    leave();
  });
});

describe('the queue of each player', () => {
  const away = new ApiError('unavailable', 'Down.', null);
  const whose = () => postAttempt.mock.calls.map(([{ puzzle_id: puzzle }, player]) => [puzzle, player]);
  afterEach(() => becomePlayer(null));

  it('is sent as theirs, also when somebody else is on the page', async () => {
    postAttempt.mockRejectedValue(away);
    becomePlayer('friend');
    await submitAttempt(attempt('p1'));
    becomePlayer(null);
    await submitAttempt(attempt('p2'));
    postAttempt.mockReset().mockResolvedValue({ ok: true });
    await flushAttempts();
    expect(whose()).toEqual([['p2', null]]);
    expect(await attemptsWaiting('friend')).toBe(1);
    expect(await allAttemptsGoUp('friend')).toBe(0);
    expect(whose()).toEqual([['p2', null], ['p1', 'friend']]);
    expect(await attemptsWaiting('friend')).toBe(0);
  });

  it('stays theirs when the device could not keep a result', async () => {
    const setItem = jest.mocked(AsyncStorage.setItem);
    const keep = setItem.getMockImplementation()!;
    setItem.mockRejectedValue(new Error('Storage is full.'));
    postAttempt.mockRejectedValue(away);
    becomePlayer('friend');
    await submitAttempt(attempt('p1'));
    becomePlayer(null);
    postAttempt.mockReset().mockResolvedValue({ ok: true });
    await flushAttempts();
    expect(whose()).toEqual([]);
    expect(await allAttemptsGoUp('friend')).toBe(0);
    setItem.mockImplementation(keep);
    expect(whose()).toEqual([['p1', 'friend']]);
  });

  it('has not gone up while a result waits for something that may pass, and says how many were refused', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify(['p1', 'p2', 'p3'].map((id) => ({ id, attempt: attempt(id) }))));
    const broken = new ApiError('internal', 'Something went wrong on the server.', 500);
    postAttempt.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(broken).mockResolvedValueOnce({ ok: true });
    await expect(allAttemptsGoUp(null)).rejects.toBe(broken);
    expect(await queued()).toEqual(['p2']);
    postAttempt.mockRejectedValueOnce(new ApiError('not_found', 'Puzzle set set_1 does not exist.', 404));
    expect(await allAttemptsGoUp(null)).toBe(1);
    expect(await queued()).toEqual([]);
  });
});
