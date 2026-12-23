import { isThreadColor, nextColor, THREAD_COLORS, type ThreadColor } from './threads';

const threads = (...list: [ThreadColor, number][]) => list.map(([color, used]) => ({ color, used }));

test('threads take the colours in their order', () => {
  const open: { color: ThreadColor; used: number }[] = [];
  for (let used = 0; used < THREAD_COLORS.length; used++) open.push({ color: nextColor(open), used });
  expect(open.map((one) => one.color)).toEqual(THREAD_COLORS);
});

test('a colour that came free is given out again before a later one', () => {
  expect(nextColor(threads(['blue', 5], ['teal', 1]))).toBe('walnut');
  expect(nextColor(threads(['walnut', 1]))).toBe('blue');
});

test('with all eight in use, the one whose thread was used longest ago', () => {
  const all = THREAD_COLORS.map((color, index) => ({ color, used: 100 - index }));
  expect(nextColor(all)).toBe('green');
  // A second green thread that is in use now keeps green busy.
  expect(nextColor([...all, { color: 'green', used: 200 }])).toBe('plum');
});

test('only the eight names are colours', () => {
  expect(isThreadColor('olive')).toBe(true);
  expect([null, 'plain', 'red', 3].some(isThreadColor)).toBe(false);
});
