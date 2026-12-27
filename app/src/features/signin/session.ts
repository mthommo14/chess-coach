// Until when this browser's session on the hosted copy holds by its own date, and whose it is. The session itself is a
// cookie that no script can read. With the date the app can open before the server has answered, and with nothing it waits.
// public/index.html reads the same name for the date.
import { hereAt } from '@/api/clock';
import { fields, text } from '@/lib/check';

export const KEY = 'chess-coach.session.v1';
export const WHO_KEY = 'chess-coach.who.v1';

/** Who was signed in here last. It is kept after their session, so that they only have to press a button for a new code. */
interface Who {
  readonly email: string;
  /** By the clock of this device. */
  readonly ends: number;
  /** `new` has an account and no player yet, so there is nothing to open. `out` was signed out from somewhere else. */
  readonly state: 'in' | 'new' | 'out';
}

function readWho(): Who | null {
  try {
    const kept = fields(JSON.parse(window.localStorage.getItem(WHO_KEY) ?? 'null'));
    const email = text(kept.email);
    const state = (['in', 'new', 'out'] as const).find((one) => one === kept.state);
    return email && state && typeof kept.ends === 'number' ? { email, state, ends: kept.ends } : null;
  } catch {
    return null; // no storage, or something that is not ours
  }
}

function keep(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Without storage the page waits for the server, as on a first visit.
  }
}

/** What the server has said about it. The date is only kept for who has a player that the app could open with. */
export function keepSession(ends: string | null, email: string | null, hasPlayer: boolean) {
  const until = hereAt(ends);
  keep(KEY, until !== null && hasPlayer ? new Date(until).toISOString() : null);
  keep(WHO_KEY, until !== null && email ? JSON.stringify({ email, ends: until, state: hasPlayer ? 'in' : 'new' } satisfies Who) : null);
}

/** The server has said that there is none. Who it was is still known. */
export function endSession() {
  keep(KEY, null);
  const who = readWho();
  if (who) keep(WHO_KEY, JSON.stringify({ ...who, state: 'out' } satisfies Who));
}

export function sessionHolds(): boolean {
  try {
    return Date.parse(window.localStorage.getItem(KEY) ?? '') > Date.now();
  } catch {
    return false;
  }
}

/** Somebody is signed in here who has not begun yet. */
export function isNewHere(): boolean {
  const who = readWho();
  return who?.state === 'new' && who.ends > Date.now();
}

/** The address this browser signed in with last. */
export const lastEmail = (): string | null => readWho()?.email ?? null;

/** Whom the sign-in page knows, and whether their 30 days are over or their session was ended somewhere else. */
export function knownHere(now = Date.now()): { readonly email: string; readonly over: boolean } | null {
  const who = readWho();
  return who && { email: who.email, over: who.ends <= now };
}
