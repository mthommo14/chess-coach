import { formatDate, formatDateTime, formatDay, formatElapsed, formatTime, setTimeZone, timeZone, timeZoneLabel } from './time';

afterEach(() => setTimeZone('Australia/Perth'));

describe('Perth time', () => {
  it('adds eight hours to UTC, with no daylight saving', () => {
    expect(formatTime('2026-12-20T03:15:00Z')).toBe('11:15 am');
    expect(formatTime('2026-06-20T03:15:00Z')).toBe('11:15 am');
  });

  it('rolls over to the next Perth day', () => {
    expect(formatDateTime('2026-11-12T18:41:00Z')).toBe('13 Nov 2026, 2:41 am');
    expect(formatDate('2026-12-31T16:00:00Z')).toBe('1 Jan 2027');
    expect(formatDay('2026-12-31T16:00:00Z')).toBe('2027-01-01');
  });

  it('shows noon and midnight as 12', () => {
    expect(formatTime('2026-12-20T04:00:00Z')).toBe('12:00 pm');
    expect(formatTime('2026-12-20T16:05:00Z')).toBe('12:05 am');
  });

  it('formats elapsed seconds', () => {
    expect(formatElapsed(0)).toBe('0s');
    expect(formatElapsed(59)).toBe('59s');
    expect(formatElapsed(65)).toBe('1m 05s');
  });
});

describe("another player's time zone", () => {
  it('follows its daylight saving', () => {
    setTimeZone('America/New_York');
    expect(formatDateTime('2026-12-20T03:15:00Z')).toBe('19 Dec 2026, 10:15 pm');
    expect(formatDateTime('2026-06-20T04:05:00Z')).toBe('20 Jun 2026, 12:05 am');
    expect(timeZoneLabel()).toBe('New York time');
    setTimeZone('Australia/Perth');
    expect(formatTime('2026-12-20T03:15:00Z')).toBe('11:15 am');
    expect(timeZoneLabel()).toBe('Perth time');
  });

  it('stays as it was for a name nobody knows, and shows nothing for a time that is none', () => {
    setTimeZone('Europe/London');
    setTimeZone('Mars/Olympus');
    expect(timeZone()).toBe('Europe/London');
    expect(formatDateTime('soon')).toBe('');
    expect(formatDay('soon')).toBe('');
  });
});
