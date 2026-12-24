// What is wanted of the next game, while it is being chosen on the page of Play. The last game that began is kept in the
// browser, so the next one is two presses away.
import { useSyncExternalStore } from 'react';

import { readWishes, type From, type Wishes } from './wishes';

const KEY = 'chess-coach.next-game.v1';

export interface Wanted {
  readonly wishes: Wishes;
  readonly from: From;
  /** The position that was set up for it. */
  readonly own: string | null;
}

let now: Wanted | null = null;
const listeners = new Set<() => void>();

function kept(): Wishes {
  try {
    return readWishes(JSON.parse(window.localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return readWishes(null);
  }
}

const read = (): Wanted => (now ??= { wishes: kept(), from: 'start', own: null });

export function want(change: Partial<Wanted>) {
  now = { ...read(), ...change };
  for (const listener of listeners) listener();
}
export const wish = (change: Partial<Wishes>) => want({ wishes: { ...read().wishes, ...change } });

/** The page begins with what the last game was like, whatever was looked at and left since. */
export const wantAnew = (from: From, change: Partial<Wishes> = {}) => want({ wishes: { ...kept(), ...change }, from });

/** This is the game that begins now. */
export function keepWanted() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(read().wishes));
  } catch {
    // Full or blocked: it holds until the page closes.
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useWanted = (): Wanted => useSyncExternalStore(subscribe, read, read);
