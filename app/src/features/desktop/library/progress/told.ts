// A game's accuracy is counted more strictly than it was (engine/README.md, "Conventions"), so that of every game went down at
// once. Who may have seen the numbers from before is told so on the page of progress (`Stricter.tsx`), until they put it away.
import { keyFor } from '@/api/player';
import { dayOf } from '@/features/signin/day';

export const KEY = 'chess-coach.stricter.v1';
/** 31 March 2027, the last day on which anybody is told. After it `Stricter.tsx`, this file and what they need can be deleted. */
const LAST_DAY = new Date(2027, 2, 31);

/** Whether that day is over where the browser is. */
export const isOver = (): boolean => dayOf(new Date()) > dayOf(LAST_DAY);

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
