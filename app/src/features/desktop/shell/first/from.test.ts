import { dateOf, dayAt, dayOfReach, reachesFor, shortOf, startOf } from './from';

const TODAY = '2026-12-27';

test('a day is the one on the calendar where somebody is', () => {
  const late = Date.parse('2026-12-26T18:00:00Z');
  expect(dayAt(late, 'Australia/Perth')).toBe('2026-12-27');
  expect(dayAt(late, 'America/New_York')).toBe('2026-12-26');
});

test('it begins at midnight there, also on the days on which the clocks change', () => {
  const iso = (day: string, zone: string) => new Date(startOf(day, zone)).toISOString();
  expect(iso('2026-09-27', 'Australia/Perth')).toBe('2026-09-26T16:00:00.000Z');
  expect(iso('2026-07-01', 'Europe/London')).toBe('2026-06-30T23:00:00.000Z');
  // Forward on the first of these mornings, and back on the one before the last.
  expect(iso('2026-03-29', 'Europe/Berlin')).toBe('2026-03-28T23:00:00.000Z');
  expect(iso('2026-03-30', 'Europe/Berlin')).toBe('2026-03-29T22:00:00.000Z');
  expect(iso('2026-10-26', 'Europe/Berlin')).toBe('2026-10-25T23:00:00.000Z');
});

test('the choices are 30 days, 3 months and 12 months back', () => {
  expect(reachesFor(TODAY).map(({ day }) => day)).toEqual(['2026-11-27', '2026-09-27', '2025-12-27']);
});

test('a month that is shorter gives its last day', () => {
  expect(dayOfReach('3m', '2026-05-31', '')).toBe('2026-02-28');
  expect(dayOfReach('12m', '2028-02-29', '')).toBe('2027-02-28');
});

test('for older games there is only what is earlier', () => {
  expect(reachesFor(TODAY, '2026-09-27').map(({ reach }) => reach)).toEqual(['12m']);
  expect(reachesFor(TODAY, '2025-12-27')).toEqual([]);
});

test('a day of their own is one that has come, and on which one of the sites was there', () => {
  expect(dayOfReach('day', TODAY, '2026-06-01')).toBe('2026-06-01');
  expect(dayOfReach('day', TODAY, '2007-01-01')).toBe('2007-01-01');
  for (const typed of ['', '2026-12-28', '2026-02-30', '0-1-1']) expect(dayOfReach('day', TODAY, typed)).toBeNull();
  // What a browser gives while somebody types the year, one digit after another.
  for (const typed of ['0002-09-27', '0020-09-27', '0202-09-27', '1969-12-31', '2006-12-31']) expect(dayOfReach('day', TODAY, typed)).toBeNull();
});

test('it is written with its year, unless that is this one', () => {
  expect(dateOf('2026-09-27')).toBe('27 September 2026');
  expect(shortOf('2026-09-27', TODAY)).toBe('27 September');
  expect(shortOf('2025-12-27', TODAY)).toBe('27 December 2025');
});
