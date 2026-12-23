import type { LocalResult } from '@/features/puzzle/setProgress';

import { scoreWords } from './setEnd';

/** A Wednesday, at noon where the player is. */
const NOW = new Date(2026, 11, 23, 12).getTime();
const YES: LocalResult = { result: 'solved', firstTry: true, mistakes: 0, hints: 0, at: NOW };
const NO: LocalResult = { ...YES, result: 'failed', firstTry: false };
const PAST: LocalResult = { ...NO, result: 'skipped' };
const words = (results: readonly LocalResult[], { after = 2, now = NOW, ...set }: { after?: number | null; now?: number; endless?: boolean; solved_first_try?: number; count?: number } = {}) =>
  scoreWords(
    {
      set: { puzzles: Array.from({ length: set.count ?? results.length }, (_, index) => ({ id: `${index}` })), ...set } as never,
      index: set.count ?? results.length,
      progress: { version: 1, results: Object.fromEntries(results.map((result, index) => [`${index}`, result])) },
    },
    after,
    now,
  );

test('how many went right, and on which day the others come back', () => {
  expect(words([YES, YES, YES])).toBe('All three the first time.');
  expect(words([YES, YES, NO, NO, NO])).toBe('2 of 5 the first time. The three that got away come back on Friday.');
  expect(words([YES, NO])).toBe('1 of 2 the first time. The one that got away comes back on Friday.');
});

test('looked at later, the day is still true', () => {
  const later = (days: number) => words([YES, NO, NO], { now: NOW + days * 86_400_000 });
  expect(later(1)).toBe('1 of 3 the first time. The two that got away come back tomorrow.');
  expect(later(2)).toBe('1 of 3 the first time. The two that got away are ready to be tried again.');
});

test('no day is made up', () => {
  const { at: _, ...old } = NO;
  expect(words([YES, old])).toBe('1 of 2 the first time. The one that got away comes back another day.');
  expect(words([YES, NO], { after: null })).toBe('1 of 2 the first time. The one that got away comes back another day.');
});

test('a skipped one is neither solved nor missed', () => {
  expect(words([YES, NO, PAST])).toBe('1 of 2 the first time, and one skipped. The one that got away comes back on Friday.');
  expect(words([YES, PAST])).toBe('1 of 1 the first time, and one skipped.');
  expect(words([PAST, PAST])).toBe('You went past all of them. They are still here when you like.');
});

test('played on another computer it says what the server counted, and without an end it says nothing', () => {
  expect(words([], { count: 10, solved_first_try: 7 })).toBe('7 of 10 the first time.');
  expect(words([YES, NO], { endless: true })).toBeNull();
});
