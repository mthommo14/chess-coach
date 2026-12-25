import { standsAt } from './grow';

// A bar of 504 with the menu at its left end, four buttons and the turned board at its right end, as wide and where they are.
const BAR: readonly (readonly [middle: number, wide: number])[] = [[-226, 44], [-180, 44], [-134, 44], [134, 44], [180, 44], [226, 44]];

const seenIn = (from: number) => BAR.map(([middle, wide]) => ({ middle: standsAt(middle, wide, from, 504), wide }));

test('at its own length everything stands where it is', () => {
  expect(seenIn(504).map(({ middle }) => middle)).toEqual(BAR.map(([middle]) => middle));
});

test('while the bar is still short, what stands at its ends is as far from them as it will be', () => {
  const [first, ...rest] = seenIn(400);
  expect(first!.middle).toBe(-174);
  expect(rest.at(-1)!.middle).toBe(174);
});

test('nothing changes places on the way, and what is in the middle stays there', () => {
  for (const from of [360, 400, 452, 640]) {
    const at = seenIn(from).map(({ middle }) => middle);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // The icon in a button is 20 wide.
    for (const [i, one] of at.slice(1).entries()) expect(one - at[i]!).toBeGreaterThanOrEqual(20);
  }
  expect(standsAt(0, 96, 452, 504)).toBe(0);
});

test('a thing that is longer than the bar still is stands in the middle of it', () => {
  expect(standsAt(40, 300, 200, 504)).toBe(0);
});
