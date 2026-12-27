// From which day somebody's games are brought in: the days there are to choose from, by the calendar where they are. A day
// is a text such as "2026-09-27", as the server takes it. Pure.

export type Reach = '30d' | '3m' | '12m' | 'day';

/** The earliest day there is to choose: neither site has games from before it. */
export const EARLIEST = '2007-01-01';

const DAY_MS = 86_400_000;
const isDay = (day: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(Date.parse(day)).toISOString().startsWith(day);

/** What a clock on the wall shows in this zone at a time, as if it were UTC's. */
function wallAt(at: number, zone?: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at);
  const of = (type: string) => Number(parts.find((part) => part.type === type)!.value);
  return Date.UTC(of('year'), of('month') - 1, of('day'), of('hour'), of('minute'), of('second'));
}

const textOf = (utc: number): string => new Date(utc).toISOString().slice(0, 10);

/** The day it is somewhere at a time. */
export const dayAt = (at: number, zone?: string): string => textOf(wallAt(at, zone));

/** The moment at which a day begins somewhere. */
export function startOf(day: string, zone?: string): number {
  const midnight = Date.parse(day);
  // What the clocks are ahead of UTC can change in between, so it is worked out twice.
  const once = midnight - (wallAt(midnight, zone) - midnight);
  return midnight - (wallAt(once, zone) - once);
}

const daysBefore = (day: string, days: number): string => textOf(Date.parse(day) - days * DAY_MS);

/** The same day of an earlier month, or the last one of that month where it is shorter. */
function monthsBefore(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return textOf(Date.UTC(year, month - 1 - months, Math.min(date, last)));
}

/** The day that a choice stands for. Null while no good day has been chosen: one from the earliest to today. */
export function dayOfReach(reach: Reach, today: string, own: string): string | null {
  switch (reach) {
    case '30d':
      return daysBefore(today, 30);
    case '3m':
      return monthsBefore(today, 3);
    case '12m':
      return monthsBefore(today, 12);
    case 'day':
      return isDay(own) && own >= EARLIEST && own <= today ? own : null;
  }
}

const REACHES: readonly { readonly reach: Exclude<Reach, 'day'>; readonly label: string }[] = [
  { reach: '30d', label: 'The last 30 days' },
  { reach: '3m', label: 'The last 3 months' },
  { reach: '12m', label: 'The last 12 months' },
];

/** What can be chosen besides a day of their own. With `before` only what brings in more than there is already. */
export const reachesFor = (today: string, before: string | null = null) =>
  REACHES.map(({ reach, label }) => ({ reach, label, day: dayOfReach(reach, today, '')! })).filter(({ day }) => before === null || day < before);

const LONG = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** "27 September 2026". */
export const dateOf = (day: string): string => LONG.format(Date.parse(day));
/** The same without the year, when it is this one. */
export const shortOf = (day: string, today: string): string => (day.slice(0, 4) === today.slice(0, 4) ? dateOf(day).slice(0, -5) : dateOf(day));
