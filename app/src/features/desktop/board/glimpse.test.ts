import '../../../../dev/fake-page';

import { glimpse } from './glimpse';

const one = { fen: 'one', last: null };
const two = { fen: 'two', last: null };
const pointer = (type: string, on: Element = document.body) => on.dispatchEvent(new Event(type, { bubbles: true }));

beforeEach(() => {
  jest.useFakeTimers();
  document.body.innerHTML = '<button class="move">e4</button><p>words</p>';
});
afterEach(() => {
  glimpse.end();
  jest.useRealTimers();
});

test('the board follows once the pointer rests, and then from move to move at once', () => {
  glimpse.at(one);
  expect(glimpse.now()).toBeNull();
  jest.advanceTimersByTime(100);
  expect(glimpse.now()).toBe(one);
  glimpse.off();
  jest.advanceTimersByTime(60);
  glimpse.at(two);
  expect(glimpse.now()).toBe(two);
});

test('in a list the pointer rests on each row before the board follows, and a key has it follow at once', () => {
  glimpse.inList(one, true);
  expect(glimpse.now()).toBe(one);
  for (const row of [two, one, two]) {
    glimpse.inList(row, false);
    jest.advanceTimersByTime(60);
  }
  expect(glimpse.now()).toBe(one);
  jest.advanceTimersByTime(60);
  expect(glimpse.now()).toBe(two);
});

test('a pointer that only passes shows nothing', () => {
  glimpse.at(one);
  jest.advanceTimersByTime(40);
  glimpse.off();
  jest.advanceTimersByTime(500);
  expect(glimpse.now()).toBeNull();
});

test('the board is back when nobody points any more', () => {
  glimpse.at(one, true);
  expect(glimpse.now()).toBe(one);
  glimpse.off();
  jest.advanceTimersByTime(200);
  expect(glimpse.now()).toBeNull();
});

test('a key or a press elsewhere is about the board as it is, and a press on a move keeps it', () => {
  const show = () => {
    glimpse.at(one);
    jest.advanceTimersByTime(100);
  };
  show();
  pointer('pointerdown', document.querySelector('.move')!);
  expect(glimpse.now()).toBe(one);
  pointer('pointerdown', document.querySelector('p')!);
  expect(glimpse.now()).toBeNull();
  show();
  pointer('keydown');
  expect(glimpse.now()).toBeNull();
});

test('whoever comes with a key goes on with keys', () => {
  glimpse.at(one, true);
  pointer('keydown');
  expect(glimpse.now()).toBe(one);
});
