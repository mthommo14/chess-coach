import { clockFor, clockText, freshClock, leftOf, outOfTime, pressClock, startClock, stopClock } from './clock';

const five = clockFor('5')!;

test('no clock is no clock', () => {
  expect(clockFor('none')).toBeNull();
  expect(clockFor('15')).toEqual({ base: 900_000, add: 10_000, white: 900_000, black: 900_000, since: null });
});

test('only the side to move uses time, and only while it runs', () => {
  expect(leftOf(five, 'white', 'white', 99_000)).toBe(300_000);
  const on = startClock(five, 1000);
  expect(leftOf(on, 'white', 'white', 31_000)).toBe(270_000);
  expect(leftOf(on, 'black', 'white', 31_000)).toBe(300_000);
  expect(startClock(on, 5000)).toBe(on);
});

test('a move takes what was used, adds what a move adds, and starts the other side', () => {
  const next = pressClock(startClock(clockFor('15')!, 0), 'white', 4000);
  expect(next).toMatchObject({ white: 906_000, black: 900_000, since: 4000 });
  expect(leftOf(next, 'black', 'black', 5000)).toBe(899_000);
});

test('the first move is before the clock', () => expect(pressClock(five, 'white', 9000)).toBe(five));

test('stopped, it keeps what was used', () => {
  const stopped = stopClock(startClock(five, 0), 'white', 10_000);
  expect(stopped).toMatchObject({ white: 290_000, black: 300_000, since: null });
  expect(stopClock(stopped, 'white', 99_000)).toBe(stopped);
});

test('nobody has less than nothing', () => {
  const over = stopClock(startClock(five, 0), 'black', 400_000);
  expect(outOfTime(over)).toBe('black');
  expect(outOfTime(five)).toBeNull();
  expect(outOfTime(freshClock(over))).toBeNull();
});

test.each([[300_000, '5:00'], [61_200, '1:02'], [1, '0:01'], [0, '0:00'], [906_000, '15:06']])('%i is %s', (ms, says) => expect(clockText(ms)).toBe(says));
