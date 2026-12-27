// An account that could not be linked during the first visit, because its site did not answer or too many people were
// waiting. It is kept for this player until it can be, or until they say that it is somebody else.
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
    const { site, username, why } = JSON.parse(window.localStorage.getItem(keyFor(KEY)) ?? '{}') as Partial<Sought>;
    return (site === 'chess.com' || site === 'lichess') && typeof username === 'string' && username !== '' ? { site, username, why: why === 'full' ? 'full' : 'away' } : null;
  } catch {
    return null;
  }
}
