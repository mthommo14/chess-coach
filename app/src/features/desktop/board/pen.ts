// Drawing with one finger, for a screen without a right button. It stays on until it is put away, and belongs to no board.
import { useSyncExternalStore } from 'react';

let on = false;
const listeners = new Set<() => void>();

export function setPen(to: boolean) {
  if (to === on) return;
  on = to;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const usePen = () => useSyncExternalStore(subscribe, () => on, () => false);
