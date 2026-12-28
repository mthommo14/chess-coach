// Times and days in the words of the pages about signing in and about the account. Pure.

const DAY_MS = 86_400_000;
const clockIn = (zone?: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone });
const dateIn = (zone?: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: zone });

/** "14:20". Without a zone it is the clock of this device: of somebody who has not signed in no other is known. */
export const clockText = (at: number, zone?: string): string => clockIn(zone).format(at);

/** "26 January 2027". */
export const dateText = (at: number, zone?: string): string => dateIn(zone).format(at);

/** "at 14:20", "tomorrow at 08:00" or "on 14 January", for when something can be done again. */
export function whenText(at: number, now: number, zone?: string): string {
  const day = dateText(at, zone);
  if (day === dateText(now, zone)) return `at ${clockText(at, zone)}`;
  if (day === dateText(now + DAY_MS, zone)) return `tomorrow at ${clockText(at, zone)}`;
  return `on ${day.replace(/ \d{4}$/, '')}`;
}

const SOON_MS = 90_000;
/** The last sentence of the server where that says when: "Try again in 40 minutes." Nobody knows how long the page stays open. */
const WHEN = /\s*\b(?:Try again|Ask again|Come back|You can (?:try|ask|link))\b[^.]*\.$/;
/**
 * What the server says of something that it does not do now, with the time from which it does by the clock of whoever reads
 * it, which stays true while the page is open.
 */
export const laterText = (message: string, retryAt: number | null, now: number): string =>
  retryAt === null || retryAt <= now ? message : `${message.replace(WHEN, '')} ${retryAt - now < SOON_MS ? 'Try again in a minute' : `You can try again ${whenText(retryAt, now)}`}.`;

/** "today at 14:20", "yesterday at 09:05" or "on 12 December", for when something was done. */
export function sinceText(at: number, now: number, zone?: string): string {
  const day = dateText(at, zone);
  if (day === dateText(now, zone)) return `today at ${clockText(at, zone)}`;
  if (day === dateText(now - DAY_MS, zone)) return `yesterday at ${clockText(at, zone)}`;
  return `on ${day.slice(-4) === dateText(now, zone).slice(-4) ? day.slice(0, -5) : day}`;
}
