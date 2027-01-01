import { api, ApiError } from '@/api/client';
import { becomePlayer, playerHeaders } from '@/api/player';
import type { Health, Player } from '@/api/types';
import { formatTime, setTimeZone, timeZone, timeZoneLabel } from '@/lib/time';

import { AGAIN_MS, learnTimeZone, OPEN_MS, showTimesOf } from './zone';

const player = (id: string, zone: string): Player => ({ id, site: 'chess.com', username: 'example_player', name: 'Alex', time_zone: zone, time_class: 'rapid', since: null, added_here: false });
const health = (...players: Player[]) => ({ ok: true, hosted: false, signed_in: true, claude: 'ready', players }) as unknown as Health;
const NINE_IN_LONDON = '2026-12-01T09:00:00Z';

const asked = jest.spyOn(api, 'health');
/** Lets an answer of the server be heard. */
const heard = () => jest.advanceTimersByTimeAsync(0);

beforeEach(() => {
  jest.useFakeTimers();
  asked.mockReset();
  setTimeZone('Australia/Perth');
});
afterEach(() => jest.useRealTimers());

test('the phone learns the zone of its player before it opens, and shows their own time', async () => {
  asked.mockResolvedValue(health(player('main', 'Europe/London')));
  const opened: string[] = [];
  learnTimeZone(() => opened.push(formatTime(NINE_IN_LONDON)));
  expect(opened).toEqual([]);
  await heard();
  expect(opened).toEqual(['9:00 am']);
  expect(timeZoneLabel()).toBe('London time');
  await jest.advanceTimersByTimeAsync(AGAIN_MS * 3);
  expect(asked).toHaveBeenCalledTimes(1);
});

test('without a server it opens on the usual clock, and the zone is set when the server answers', async () => {
  asked.mockRejectedValueOnce(new ApiError('unavailable', 'ChessBrain does not answer.', null)).mockResolvedValue(health(player('main', 'Europe/London')));
  const opened: string[] = [];
  const stop = learnTimeZone(() => opened.push(timeZone()));
  await heard();
  expect(opened).toEqual(['Australia/Perth']);
  expect(formatTime(NINE_IN_LONDON)).toBe('5:00 pm');
  await jest.advanceTimersByTimeAsync(AGAIN_MS);
  expect(opened).toEqual(['Australia/Perth', 'Europe/London']);
  expect(formatTime(NINE_IN_LONDON)).toBe('9:00 am');
  stop();
});

test('a server that is slow to answer does not hold the app up, and its zone is set when the answer is here', async () => {
  let answer: (health: Health) => void = () => undefined;
  asked.mockReturnValue(new Promise<Health>((resolve) => (answer = resolve)));
  const opened: string[] = [];
  const stop = learnTimeZone(() => opened.push(timeZone()));
  await jest.advanceTimersByTimeAsync(OPEN_MS - 1);
  expect(opened).toEqual([]);
  await jest.advanceTimersByTimeAsync(1);
  expect(opened).toEqual(['Australia/Perth']);
  answer(health(player('main', 'Europe/London')));
  await heard();
  expect(opened).toEqual(['Australia/Perth', 'Europe/London']);
  await jest.advanceTimersByTimeAsync(OPEN_MS + AGAIN_MS);
  expect(opened).toHaveLength(2);
  expect(asked).toHaveBeenCalledTimes(1);
  stop();
});

test('an answer that does not say who is here opens the app all the same', async () => {
  asked.mockResolvedValue({ ok: true } as unknown as Health);
  const tried = jest.fn();
  const stop = learnTimeZone(tried);
  await heard();
  expect(tried).toHaveBeenCalledTimes(1);
  expect(timeZone()).toBe('Australia/Perth');
  stop();
});

test('nobody is asked any more once it has been stopped', async () => {
  asked.mockRejectedValue(new ApiError('unavailable', 'ChessBrain does not answer.', null));
  const tried = jest.fn();
  const stop = learnTimeZone(tried);
  await heard();
  stop();
  await jest.advanceTimersByTimeAsync(AGAIN_MS * 3);
  expect(asked).toHaveBeenCalledTimes(1);
  expect(tried).toHaveBeenCalledTimes(1);
});

test('the clock is that of the player the app is about: the usual one unless another is chosen, and nobody changes nothing', () => {
  showTimesOf([]);
  expect(timeZone()).toBe('Australia/Perth');
  showTimesOf([player('main', 'Europe/London'), player('p7k2m9x4qd', 'America/New_York')]);
  expect(timeZone()).toBe('Europe/London');
  // Without the usual player the first one who is here is meant, as the server means them.
  showTimesOf([player('p7k2m9x4qd', 'America/New_York')]);
  expect(timeZone()).toBe('America/New_York');
});

test('the phone is about the player who is here, also when that is not the usual one', async () => {
  asked.mockResolvedValue(health(player('p7k2m9x4qd', 'Europe/London')));
  const opened: unknown[] = [];
  const stop = learnTimeZone(() => opened.push(playerHeaders()));
  await heard();
  expect(opened).toEqual([{ 'X-Chess-Player': 'p7k2m9x4qd' }]);
  stop();
  becomePlayer(null);
});
