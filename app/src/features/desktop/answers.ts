// The last good answers to the light questions, kept in this browser for each player apart, so that the next visit begins
// with them and nobody looks at an empty page. resource.ts shows them at once and asks again behind them. What changes by
// itself from one minute to the next, such as a game that two AIs are playing, is not among them.
import { chosenPlayer, keyFor, NOBODY } from '@/api/player';

const NAME = 'chess-coach.answer:';
/** Longer ones are not light, and would take the room of the threads. */
const MOST = 65_536;

/** What is kept, under the names that drive/data.ts and games.ts give it. */
const LIGHT = ['player', 'steps', 'strength', 'path', 'brilliant', 'walks', 'sets', 'sets:training', 'starts:', 'lessons', 'progress', 'games:first', 'ai-players'];
/** These speak of today, so tomorrow they are wrong. */
const OF_THE_DAY = ['brilliant'];

export interface KeptAnswer {
  readonly data: unknown;
  /** Something has happened since that changes it. It can still stand until the new one is here. */
  readonly old: boolean;
}

/**
 * The name of the script this page runs, which is another one after every change of the app. An answer that another
 * version kept can have another shape, so it is not read. Null while the app is being worked on, and in the phone app.
 */
const version = (): string | null => globalThis.document?.querySelector?.('script[src*="/_expo/"]')?.getAttribute('src') ?? null;

/** The page is about to go, and everything in it with it. */
let over = false;

/** Where the answer to `key` is kept for the player this page is about now. Null when it is not kept. */
export const placeOf = (key: string): string | null => (LIGHT.includes(key) && chosenPlayer() !== NOBODY && version() !== null ? keyFor(NAME + key) : null);

const names = (): string[] => Object.keys(window.localStorage).filter((name) => name.startsWith(NAME));

const headOf = (key: string, old: boolean) => `${version()}\n${OF_THE_DAY.includes(key) ? new Date().toDateString() : ''}\n${old ? 'old' : ''}\n`;

export function keptAnswer(key: string): KeptAnswer | null {
  const place = placeOf(key);
  if (place === null) return null;
  try {
    const text = window.localStorage.getItem(place) ?? '';
    const old = text.startsWith(headOf(key, true));
    const head = headOf(key, old);
    return text.startsWith(head) ? { data: JSON.parse(text.slice(head.length)), old } : null;
  } catch {
    return null; // no storage, or something that is not ours
  }
}

/** Keeps an answer in the place that was its own when it was asked for: the page can be about somebody else by now. */
export function keepAnswer(key: string, place: string | null, data: unknown, old: boolean) {
  if (place === null || over) return;
  try {
    const text = JSON.stringify(data);
    if (text.length <= MOST) window.localStorage.setItem(place, headOf(key, old) + text);
    else window.localStorage.removeItem(place);
  } catch {
    // The room is full or closed. The next visit asks, as it did before.
  }
}

/** What is kept under names that begin with `prefix` is no longer how it is. */
export function outdate(prefix: string) {
  for (const key of LIGHT) {
    const place = key.startsWith(prefix) ? placeOf(key) : null;
    if (place === null) continue;
    try {
      const head = headOf(key, false);
      const text = window.localStorage.getItem(place);
      if (text?.startsWith(head)) window.localStorage.setItem(place, headOf(key, true) + text.slice(head.length));
    } catch {
      // No storage, so nothing was kept.
    }
  }
}

/** Forgets the answers of everybody, before the page goes: somebody signed out, or what is kept cannot be drawn. */
export function forgetAnswers() {
  over = true;
  keepOnlyOf([]);
}

/** Somebody else goes on in the same page, and what is answered to them is kept again. */
export function keepAnswers() {
  over = false;
}

/** Forgets the answers of players who are no longer here. Null is the usual player. */
export function keepOnlyOf(players: readonly (string | null)[]) {
  try {
    const theirs = new Set(players.flatMap((id) => LIGHT.map((key) => keyFor(NAME + key, id))));
    for (const name of names()) if (!theirs.has(name)) window.localStorage.removeItem(name);
  } catch {
    // No storage, so nothing was kept.
  }
}
