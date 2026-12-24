import { canUndo, hideToast, holdToast, letToastGo, pressToast, showToast, toastAt, toastNow } from './toast';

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

test('a message about one thread is not seen in another, and cannot be answered from there', () => {
  const undone = jest.fn();
  toastAt('t1');
  showToast('You gave up.', { of: 't1', action: { label: 'Undo', run: undone } });
  expect(canUndo(toastNow())).toBe(true);
  toastAt('t2');
  expect(toastNow()).toBeNull();
  expect(canUndo(toastNow())).toBe(false);
  // Somebody who only looked elsewhere finds it again.
  jest.advanceTimersByTime(3000);
  toastAt('t1');
  expect(toastNow()?.text).toBe('You gave up.');
  pressToast();
  expect(undone).toHaveBeenCalledTimes(1);
});

test('its time goes on elsewhere, also when the pointer was on it', () => {
  toastAt('t1');
  showToast('You gave up.', { of: 't1', action: { label: 'Undo', run: () => undefined } });
  holdToast();
  toastAt('t2');
  jest.advanceTimersByTime(10_000);
  toastAt('t1');
  expect(toastNow()).toBeNull();
});

test('a message that is about no thread goes along', () => {
  toastAt('t1');
  showToast('Deleted.');
  toastAt('t2');
  expect(toastNow()?.text).toBe('Deleted.');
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
