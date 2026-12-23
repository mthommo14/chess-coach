import { hideToast, holdToast, letToastGo, showToast, toastNow } from './toast';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  hideToast();
  jest.useRealTimers();
});

test('a message goes after 5 seconds, and one with something to do after 10', () => {
  showToast('Saved.');
  jest.advanceTimersByTime(4999);
  expect(toastNow()?.text).toBe('Saved.');
  jest.advanceTimersByTime(1);
  expect(toastNow()).toBeNull();

  showToast('Deleted.', { action: { label: 'Undo', run: () => undefined } });
  jest.advanceTimersByTime(9999);
  expect(toastNow()?.text).toBe('Deleted.');
  jest.advanceTimersByTime(1);
  expect(toastNow()).toBeNull();
});

test('it waits while somebody is at it, and a newer one takes its place', () => {
  showToast('One.');
  holdToast();
  jest.advanceTimersByTime(60_000);
  expect(toastNow()?.text).toBe('One.');
  showToast('Two.');
  holdToast();
  letToastGo();
  jest.advanceTimersByTime(4999);
  expect(toastNow()?.text).toBe('Two.');
  jest.advanceTimersByTime(1);
  expect(toastNow()).toBeNull();
});
