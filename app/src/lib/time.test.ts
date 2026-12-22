import { formatElapsed, formatPerthDate, formatPerthDateTime, formatPerthTime } from './time';

describe('Perth time', () => {
  it('adds eight hours to UTC, with no daylight saving', () => {
    expect(formatPerthTime('2026-12-20T03:15:00Z')).toBe('11:15 am');
    expect(formatPerthTime('2026-06-20T03:15:00Z')).toBe('11:15 am');
  });

  it('rolls over to the next Perth day', () => {
    expect(formatPerthDateTime('2026-11-12T18:41:00Z')).toBe('13 Nov 2026, 2:41 am');
    expect(formatPerthDate('2026-12-31T16:00:00Z')).toBe('1 Jan 2027');
  });

  it('shows noon and midnight as 12', () => {
    expect(formatPerthTime('2026-12-20T04:00:00Z')).toBe('12:00 pm');
    expect(formatPerthTime('2026-12-20T16:05:00Z')).toBe('12:05 am');
  });

  it('formats elapsed seconds', () => {
    expect(formatElapsed(0)).toBe('0s');
    expect(formatElapsed(59)).toBe('59s');
    expect(formatElapsed(65)).toBe('1m 05s');
  });
});
