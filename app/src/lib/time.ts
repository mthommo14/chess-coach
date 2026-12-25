// Days and times as the player reads them, in their own time zone and not the device's. The server says which it is
// (`players` in GET /api/health); until then, and where nothing else is set, it is Perth's.
const USUAL = 'Australia/Perth';
// Perth is UTC+8 all year, with no daylight saving, so its conversion is a fixed offset. Doing it by hand avoids
// depending on time-zone data in the JavaScript engine.
const PERTH_OFFSET_MS = 8 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

let zone = USUAL;
let clock: Intl.DateTimeFormat | null = null; // null for Perth

/** Whose clock is shown from now on. A name this engine does not know changes nothing. Set it before a time is drawn. */
export function setTimeZone(name: string) {
  if (name === zone) return;
  try {
    clock =
      name === USUAL
        ? null
        : new Intl.DateTimeFormat('en-GB', { timeZone: name, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    zone = name;
  } catch {
    // Not a zone here.
    return;
  }
  times = timesOf();
  for (const drawAgain of drawn) drawAgain();
}

export const timeZone = (): string => zone;

/** "Perth time", for beside a time. */
export const timeZoneLabel = (): string => `${zone.split('/').pop()!.replaceAll('_', ' ')} time`;

function partsOf(iso: string) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  if (clock) {
    const found = new Map(clock.formatToParts(ms).map((part) => [part.type, Number(part.value)]));
    return { year: found.get('year')!, month: found.get('month')! - 1, day: found.get('day')!, hours: found.get('hour')!, minutes: found.get('minute')! };
  }
  const date = new Date(ms + PERTH_OFFSET_MS);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth(),
    day: date.getUTCDate(),
    hours: date.getUTCHours(),
    minutes: date.getUTCMinutes(),
  };
}

/** "3:42 pm". */
export function formatTime(iso: string): string {
  const parts = partsOf(iso);
  if (!parts) return '';
  const hour12 = parts.hours % 12 === 0 ? 12 : parts.hours % 12;
  return `${hour12}:${String(parts.minutes).padStart(2, '0')} ${parts.hours < 12 ? 'am' : 'pm'}`;
}

/** "12 Nov 2026". */
export function formatDate(iso: string): string {
  const parts = partsOf(iso);
  if (!parts) return '';
  return `${parts.day} ${MONTHS[parts.month]} ${parts.year}`;
}

/** "2026-11-12". */
export function formatDay(iso: string): string {
  const parts = partsOf(iso);
  if (!parts) return '';
  return [parts.year, parts.month + 1, parts.day].map((part) => String(part).padStart(2, '0')).join('-');
}

/** "12 Nov 2026, 6:41 pm". */
export function formatDateTime(iso: string): string {
  const date = formatDate(iso);
  return date ? `${date}, ${formatTime(iso)}` : '';
}

/** Whole seconds as "12s", "1m 05s". */
export function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, seconds)}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

/** The clock for what is drawn (`useTimes`). It is another one whenever another zone is shown, so that a part of the page
 * that drew a time with it draws it again. */
export interface Times {
  readonly formatTime: typeof formatTime;
  readonly formatDateTime: typeof formatDateTime;
  /** "Perth time", for beside a time. */
  readonly zoneLabel: string;
}

const timesOf = (): Times => ({ formatTime, formatDateTime, zoneLabel: timeZoneLabel() });
let times = timesOf();
const drawn = new Set<() => void>();

export const timesNow = (): Times => times;

/** Calls `drawAgain` whenever another clock is shown. Returns how to stop that. */
export function onTimeZone(drawAgain: () => void): () => void {
  drawn.add(drawAgain);
  return () => {
    drawn.delete(drawAgain);
  };
}
