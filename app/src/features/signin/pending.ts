// The code that somebody is waiting for, kept in this browser for as long as it lives: on a phone they go to their mail
// for it, and the browser may have thrown the page away when they come back. The times are by the clock of this device.
import { fields, text } from '@/lib/check';

export const KEY = 'chess-coach.code.v1';
/** Somebody who comes back this long after a code has run out begins again at the address, which is still filled in. */
const LONG_OVER_MS = 60 * 60_000;

export interface Pending {
  readonly email: string;
  /** What the code belongs to. Without it a right code is worth nothing. */
  readonly ask: string;
  readonly sentAt: number;
  /** Before this no other is sent. */
  readonly againAt: number;
  readonly expiresAt: number;
  /** After too many wrong ones: from when on there can be a new one. */
  readonly blockedUntil: number | null;
  /** They went back for another address. The code works all the same, for when it was the right one after all. */
  readonly left: boolean;
}

const at = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export function readPending(now = Date.now()): Pending | null {
  try {
    const kept = fields(JSON.parse(window.localStorage.getItem(KEY) ?? 'null'));
    const [email, ask, sentAt, againAt, expiresAt] = [text(kept.email), text(kept.ask), at(kept.sentAt), at(kept.againAt), at(kept.expiresAt)];
    if (!email || !ask || sentAt === null || againAt === null || expiresAt === null) return null;
    const blockedUntil = at(kept.blockedUntil);
    return { email, ask, sentAt, againAt, expiresAt, blockedUntil, left: kept.left === true || now > Math.max(expiresAt, blockedUntil ?? 0) + LONG_OVER_MS };
  } catch {
    return null; // no storage, or something that is not ours
  }
}

export function keepPending(pending: Pending | null) {
  try {
    if (pending) window.localStorage.setItem(KEY, JSON.stringify(pending));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Without storage the step holds for as long as the page is open.
  }
}
