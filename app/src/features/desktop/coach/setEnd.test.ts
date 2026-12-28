import type { LocalResult } from '@/features/puzzle/setProgress';

import { setTimeZone } from '@/lib/time';

import { scoreWords } from './setEnd';

/** A Wednesday, at noon in Perth. */
const NOW = Date.parse('2026-12-23T04:00:00Z');
const YES: LocalResult = { result: 'solved', firstTry: true, mistakes: 0, hints: 0, at: NOW };
const NO: LocalResult = { ...YES, result: 'failed', firstTry: false };
const PAST: LocalResult = { ...NO, result: 'skipped' };
const words = (results: readonly LocalResult[], { after = 2, now = NOW, ...set }: { after?: number | null; now?: number; endless?: boolean; solved_first_try?: number; good?: number; count?: number } = {}) =>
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

test('a day begins at four in the morning, as the server counts it', () => {
  const at = Date.parse('2026-12-23T16:30:00Z'); // half past midnight in Perth
  const seen = (now: string) => words([YES, { ...NO, at }], { after: 1, now: Date.parse(now) });
  expect(seen('2026-12-23T16:31:00Z')).toBe('1 of 2 the first time. The one that got away comes back tomorrow.');
  expect(seen('2026-12-24T01:00:00Z')).toBe('1 of 2 the first time. The one that got away is ready to be tried again.');
});

test('it is the day where the player is, whatever the clock of the device says', () => {
  const on = (zone: string) => {
    setTimeZone(zone);
    return words([YES, NO])!.split(' on ')[1];
  };
  // Noon on Friday in Perth is still Thursday in Honolulu.
  expect([on('Pacific/Kiritimati'), on('Pacific/Honolulu'), on('Australia/Perth')]).toEqual(['Friday.', 'Thursday.', 'Friday.']);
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

test('one that ended with another good move is neither right the first time nor one that got away', () => {
  const good: LocalResult = { ...NO, result: 'good' };
  // Five of them, and every one is accounted for.
  expect(words([YES, YES, good, NO, NO])).toBe('Two right the first time, and a good move in one more. The two that got away come back on Friday.');
  expect(words([YES, good, good, PAST])).toBe('One right the first time, a good move in two more, and one skipped.');
  expect(words([good, NO, NO])).toBe('None right the first time, and a good move in one. The two that got away come back on Friday.');
  expect(words([good, PAST, PAST])).toBe('A good move in one, and two skipped.');
  expect(words([good, good, good])).toBe('A good move in all three, and a better one to find.');
});

test('played on another computer it says what the server counted, and without an end it says nothing', () => {
  expect(words([], { count: 10, solved_first_try: 7 })).toBe('7 of 10 the first time.');
  expect(words([], { count: 10, solved_first_try: 7, good: 1 })).toBe('Seven right the first time, two not, and a good move in one more.');
  expect(words([], { count: 10, solved_first_try: 9, good: 1 })).toBe('Nine right the first time, and a good move in one more.');
  expect(words([YES, NO], { endless: true })).toBeNull();
});
