// The one thing that the pill says at this moment, with the one button that belongs to it. Pure.
import type { Loss } from '../board/play/loss';
import { PIECE_NAMES } from '../board/play/risk';
import { canUndo, type Toast } from '../toast';
import type { PillWords } from './pillWords';

export interface Saying {
  /** Everything but how the board stands goes away again, so the buttons of the board make room for it, unless it has short words. */
  readonly what: 'refused' | 'toast' | 'lost' | 'state';
  readonly words: PillWords;
  readonly button: { readonly label: string; readonly hotkey?: string } | null;
}

const lostWords = ({ piece, got }: Loss): string => `Your ${PIECE_NAMES[piece]} was taken${got ? ` for a ${PIECE_NAMES[got]}` : ''}`;

/**
 * What matters most comes first: why a piece went back, because the hand is still at it, then what was just done and can be
 * undone, and then a piece that was lost, which is said until the next move. `words` is how the board stands. `near` is the
 * talk of a phone, in sight a finger's breadth from the bar: it says itself that a piece was lost, with the same button.
 */
export function sayingOf({ refused, toast, loss, words, near }: {
  readonly refused: string | null;
  readonly toast: Toast | null;
  readonly loss: Loss | null;
  readonly words: PillWords | null;
  readonly near: boolean;
}): Saying | null {
  if (refused !== null) return { what: 'refused', words: { kind: 'words', text: refused }, button: null };
  if (toast) {
    const button = toast.action && { label: toast.action.label, ...(canUndo(toast) ? { hotkey: 'Ctrl Z' } : {}) };
    return { what: 'toast', words: { kind: 'words', text: toast.text, ...(toast.short ? { short: toast.short } : {}) }, button };
  }
  if (loss && !near) return { what: 'lost', words: { kind: 'words', text: lostWords(loss) }, button: { label: 'Take it back' } };
  return words && { what: 'state', words, button: null };
}
