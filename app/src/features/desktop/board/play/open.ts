// Which window of the board is open: the one that begins a game, the one a position is set up in, or the one that asks about
// a pasted game.
import { useSyncExternalStore } from 'react';

import type { ReadGame } from '@/api/types';

import { closeOver } from '../../shell/Over';
import { toBoard } from '../../shell/Skips';

export type Open =
  /** `fen` is where the game begins, when that is known already. `two` when two people here want to play. */
  | { readonly what: 'game'; readonly fen: string | null; readonly two: boolean }
  | { readonly what: 'setup' }
  /** What has to be known of a pasted game that is on a board. */
  | { readonly what: 'keep'; readonly read: ReadGame; readonly board: string };

let open: Open | null = null;
const listeners = new Set<() => void>();

function set(next: Open | null) {
  open = next;
  for (const listener of listeners) listener();
}

export const newGame = (fen: string | null = null) => set({ what: 'game', fen, two: false });
export const newGameForTwo = () => set({ what: 'game', fen: null, two: true });
export const setUp = () => set({ what: 'setup' });
export const askAbout = (read: ReadGame, board: string) => set({ what: 'keep', read, board });
export const closeWindow = () => set(null);

/** Goes to the board that has just come, when what was pressed for it is gone. */
export const focusBoard = () =>
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) toBoard()?.focus({ preventScroll: true });
  });

/** Closes it because there is something new on the board, and that is where the focus goes. */
export function closeForBoard(pressed: Parameters<typeof closeOver>[0]) {
  closeOver(pressed);
  (document.activeElement as HTMLElement | null)?.blur();
  focusBoard();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useOpen = (): Open | null => useSyncExternalStore(subscribe, () => open, () => null);
