// An account that could not be looked up during the first visit, because its site did not answer. It is kept for this
// player until the site answers, or until they say that it is somebody else.
import { keyFor } from '@/api/player';

import type { Sought } from './told';

const KEY = 'chess-coach.sought.v1';

export function keepSought(sought: Sought | null) {
  try {
    if (sought) window.localStorage.setItem(keyFor(KEY), JSON.stringify(sought));
    else window.localStorage.removeItem(keyFor(KEY));
  } catch {
    // No storage: it can be added on the page about them.
  }
}

export function readSought(): Sought | null {
  try {
    const { site, username } = JSON.parse(window.localStorage.getItem(keyFor(KEY)) ?? '{}') as Partial<Sought>;
    return (site === 'chess.com' || site === 'lichess') && typeof username === 'string' && username !== '' ? { site, username } : null;
  } catch {
    return null;
  }
}
