import { hereAt, noteServerTime } from './clock';

const NOW = Date.parse('2026-12-27T06:00:00Z');
afterEach(() => noteServerTime(new Date().toUTCString()));

test('a time of the server is shown by the clock of the device, whichever way that is out', () => {
  expect(hereAt('2026-12-27T06:15:00Z')).toBe(NOW + 15 * 60_000);
  noteServerTime('Sun, 27 Dec 2026 05:40:00 GMT', NOW);
  expect(hereAt('2026-12-27T05:55:00Z')).toBe(NOW + 15 * 60_000);
  noteServerTime('Sun, 27 Dec 2026 06:20:00 GMT', NOW);
  expect(hereAt('2026-12-27T06:35:00Z')).toBe(NOW + 15 * 60_000);
});

test('the seconds that an answer takes are not the clock, and an answer without a time says nothing', () => {
  noteServerTime('Sun, 27 Dec 2026 05:40:00 GMT', NOW);
  noteServerTime(null, NOW);
  expect(hereAt('2026-12-27T05:40:00Z')).toBe(NOW);
  noteServerTime('Sun, 27 Dec 2026 05:59:57 GMT', NOW);
  expect(hereAt('2026-12-27T06:00:00Z')).toBe(NOW);
});

test('no time is no time', () => {
  expect(hereAt(null)).toBeNull();
  expect(hereAt('soon')).toBeNull();
});
