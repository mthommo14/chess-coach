// Which window of the board is open: the one that begins a game, or the one a position is set up in.
import { useSyncExternalStore } from 'react';

export type Open =
  /** `fen` is where the game begins, when that is known already. */
  | { readonly what: 'game'; readonly fen: string | null }
  | { readonly what: 'setup' };

let open: Open | null = null;
const listeners = new Set<() => void>();

function set(next: Open | null) {
  open = next;
  for (const listener of listeners) listener();
}

export const newGame = (fen: string | null = null) => set({ what: 'game', fen });
export const setUp = () => set({ what: 'setup' });
export const closeWindow = () => set(null);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useOpen = (): Open | null => useSyncExternalStore(subscribe, () => open, () => null);
