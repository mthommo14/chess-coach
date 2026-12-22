// Perth (AWST) is UTC+8 all year, with no daylight saving, so the conversion is a fixed
// offset. Doing it by hand avoids depending on time-zone data in the JavaScript engine.
const PERTH_OFFSET_MS = 8 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function perthParts(iso: string) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms + PERTH_OFFSET_MS);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth(),
    day: date.getUTCDate(),
    hours: date.getUTCHours(),
    minutes: date.getUTCMinutes(),
  };
}

/** "3:42 pm" in Perth time. */
export function formatPerthTime(iso: string): string {
  const parts = perthParts(iso);
  if (!parts) return '';
  const hour12 = parts.hours % 12 === 0 ? 12 : parts.hours % 12;
  return `${hour12}:${String(parts.minutes).padStart(2, '0')} ${parts.hours < 12 ? 'am' : 'pm'}`;
}

/** "12 Nov 2026" in Perth time. */
export function formatPerthDate(iso: string): string {
  const parts = perthParts(iso);
  if (!parts) return '';
  return `${parts.day} ${MONTHS[parts.month]} ${parts.year}`;
}

/** "12 Nov 2026, 6:41 pm" in Perth time. */
export function formatPerthDateTime(iso: string): string {
  const date = formatPerthDate(iso);
  return date ? `${date}, ${formatPerthTime(iso)}` : '';
}

/** Whole seconds as "12s", "1m 05s". */
export function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, seconds)}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}
