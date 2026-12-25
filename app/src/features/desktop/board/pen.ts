// Drawing with one finger, for a screen without a pen or a right button. It stays on until it is put away, and belongs to no board.
import { useSyncExternalStore } from 'react';

/** Whether a pen made the touch. Only Safari has to say so: in other browsers a pen makes none. */
export const isPen = (touch: Touch): boolean => 'touchType' in touch && touch.touchType === 'stylus';

/** Whether the board is touched with a finger. */
export const isFinger = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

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
