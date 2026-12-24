import { api } from '@/api/client';

import { SESSION_MS, STOP_GRACE_MS, stopFor } from './stopTurn';

const interrupt = jest.spyOn(api, 'interrupt');

beforeEach(() => {
  jest.useFakeTimers();
  interrupt.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => jest.useRealTimers());

test('a first question is stopped on the server as soon as the server has named its conversation', () => {
  const controller = new AbortController();
  const stop = stopFor(controller, () => true);
  stop.ask(null);
  expect(interrupt).not.toHaveBeenCalled();
  expect(controller.signal.aborted).toBe(false);
  stop.found('s1');
  expect(interrupt).toHaveBeenCalledWith('s1');
  stop.found('s1');
  expect(interrupt).toHaveBeenCalledTimes(1);
});

test('it ends here all the same when the server never names the conversation', () => {
  const controller = new AbortController();
  stopFor(controller, () => true).ask(null);
  jest.advanceTimersByTime(SESSION_MS - 1);
  expect(controller.signal.aborted).toBe(false);
  jest.advanceTimersByTime(1);
  expect(controller.signal.aborted).toBe(true);
  expect(interrupt).not.toHaveBeenCalled();
});

test('a conversation that is known is stopped at once, and dropped here when the server does not end it', () => {
  const controller = new AbortController();
  stopFor(controller, () => true).ask('s1');
  expect(interrupt).toHaveBeenCalledWith('s1');
  expect(controller.signal.aborted).toBe(false);
  jest.advanceTimersByTime(STOP_GRACE_MS);
  expect(controller.signal.aborted).toBe(true);
});

test('a server that cannot be asked to stop ends the answer here', async () => {
  interrupt.mockRejectedValue(new Error('no'));
  const controller = new AbortController();
  stopFor(controller, () => true).ask('s1');
  await jest.advanceTimersByTimeAsync(0);
  expect(controller.signal.aborted).toBe(true);
});

test('a stream that is over is left alone, and a conversation that is named without a Stop is not stopped', () => {
  const controller = new AbortController();
  const stop = stopFor(controller, () => false);
  stop.found('s1');
  expect(interrupt).not.toHaveBeenCalled();
  stop.ask('s1');
  jest.advanceTimersByTime(STOP_GRACE_MS + SESSION_MS);
  expect(controller.signal.aborted).toBe(false);
});
