// A game's accuracy is counted more strictly than it was (engine/README.md, "Conventions"), so that of every game went down at
// once. Who may have seen the numbers from before is told so on the page of progress (`Stricter.tsx`), until they put it away.
import { keyFor } from '@/api/player';

const KEY = 'chess-coach.stricter.v1';

export function isTold(): boolean {
  try {
    return window.localStorage.getItem(keyFor(KEY)) !== null;
  } catch {
    return false;
  }
}

/** They have read it, or are new here and have never seen another number. */
export function noteTold(): void {
  try {
    window.localStorage.setItem(keyFor(KEY), 'yes');
  } catch {
    // No storage: it is said again at the next visit.
  }
}
