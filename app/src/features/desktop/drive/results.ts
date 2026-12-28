// Whether what comes after a set is still on its way. What was next before the last puzzle can be the very step that it
// finished, so nobody is led there while its result goes to the server and the server is asked again.
import { useSyncExternalStore } from 'react';

import { nextRead } from './data';

/** So long a set that is over waits for that, from its last answer on. Then what was known before stands. */
const NEXT_MS = 5000;

/** The results that are waited for. Only the last ones count. */
let waits: Promise<unknown> | null = null;
const listeners = new Set<() => void>();

function set(next: typeof waits) {
  waits = next;
  for (const listener of listeners) listener();
}

/** What comes next hangs on these results. `sent` ends when they are with the server, or cannot get there now. */
export function waitFor(sent: Promise<unknown>) {
  const over = () => {
    if (waits === sent) set(null);
  };
  set(sent);
  setTimeout(over, NEXT_MS);
  void sent.then(nextRead, nextRead).then(over, over);
}

export const isComing = (): boolean => waits !== null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useComing = (): boolean => useSyncExternalStore(subscribe, isComing, isComing);
