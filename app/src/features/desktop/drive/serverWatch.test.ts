/** When a server that is away is asked for again. */
import { api } from '@/api/client';

import { watchServer } from './serverWatch';

const page = new EventTarget();
const asked: number[] = [];
let began = 0;

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(globalThis, { window: page, document: { visibilityState: 'visible' } });
  asked.length = 0;
  began = Date.now();
  jest.spyOn(api, 'health').mockImplementation(() => {
    asked.push(Date.now() - began);
    return Promise.reject(new Error('away'));
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  Reflect.deleteProperty(globalThis, 'window');
  Reflect.deleteProperty(globalThis, 'document');
});

test('soon at first, then every five seconds, and soon again when the network is back', async () => {
  const stop = watchServer({ away: true, coach: 'ready' });
  await jest.advanceTimersByTimeAsync(14_000);
  expect(asked).toEqual([500, 1500, 3500, 8500, 13_500]);
  page.dispatchEvent(new Event('online'));
  await jest.advanceTimersByTimeAsync(2000);
  expect(asked.slice(5)).toEqual([14_500, 15_500]);
  stop();
  page.dispatchEvent(new Event('online'));
  await jest.advanceTimersByTimeAsync(20_000);
  expect(asked).toHaveLength(7);
});

test('a coach that is not ready yet is asked for slowly, and one that is ready not at all', async () => {
  watchServer({ away: false, coach: 'ready' });
  await jest.advanceTimersByTimeAsync(60_000);
  expect(asked).toEqual([]);
  const stop = watchServer({ away: false, coach: 'unavailable' });
  await jest.advanceTimersByTimeAsync(60_000);
  expect(asked).toHaveLength(2);
  stop();
});
