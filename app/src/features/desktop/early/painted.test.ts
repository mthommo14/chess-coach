/** The app draws itself after the first screen was painted, and never waits for a picture that does not come. */
import '../../../../dev/fake-page';

import { whenPainted } from './painted';

let frames: (() => void)[] = [];
let begun = 0;
const begin = () => (begun += 1);

beforeEach(() => {
  jest.useFakeTimers();
  frames = [];
  begun = 0;
  globalThis.requestAnimationFrame = (run) => frames.push(() => run(0));
});
afterEach(() => jest.useRealTimers());

const page = (inside: string, seen = 'visible') => {
  document.body.innerHTML = `<div id="root"></div><div id="first-screen">${inside}</div>`;
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: seen });
};

test('it begins once, after the frame that the first screen is painted in', () => {
  page('<div class="app"></div>');
  whenPainted(begin);
  frames.forEach((run) => run());
  expect(begun).toBe(0);
  jest.advanceTimersByTime(1);
  expect(begun).toBe(1);
  jest.advanceTimersByTime(1000);
  expect(begun).toBe(1);
});

test('it begins at once when there is nothing to see, or nobody who looks, and also when no frame comes', () => {
  page('');
  whenPainted(begin);
  expect(begun).toBe(1);
  page('<div class="app"></div>', 'hidden');
  whenPainted(begin);
  expect(begun).toBe(2);
  page('<div class="app"></div>');
  whenPainted(begin);
  jest.advanceTimersByTime(100);
  expect(begun).toBe(3);
});
