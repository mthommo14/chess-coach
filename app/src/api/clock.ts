// The server's clock beside that of this device. Many a phone is minutes out, and a code that works for fifteen would have
// run out there before it came. Every answer says what time it is for the server, to the second.

/** How far this device is ahead of the server, in milliseconds. */
let ahead = 0;
/** An answer that was on its way for a moment is no clock that is wrong. */
const NOTHING_MS = 10_000;

export function noteServerTime(date: string | null, now = Date.now()) {
  const there = Date.parse(date ?? '');
  if (Number.isNaN(there)) return;
  ahead = Math.abs(now - there) < NOTHING_MS ? 0 : now - there;
}

/** A time of the server's, by the clock of this device. Null for none, or one that cannot be read. */
export function hereAt(time: string | null): number | null {
  const at = Date.parse(time ?? '');
  return Number.isNaN(at) ? null : at + ahead;
}
