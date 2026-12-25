// What the board shows for as long as somebody points at a move in a text. Nothing of it is kept: the board of the store
// stays as it is, and is what everything else speaks of. As soon as nobody points any more the board is back.
import { useSyncExternalStore } from 'react';

import type { LastMove } from '../store/line';

export interface Glimpse {
  readonly fen: string;
  readonly last: LastMove | null;
}

/** So long the pointer rests on the first move before the board follows. From then on it follows at once. */
const REST_MS = 90;
/** In a list it is only crossed on the way to a row, so there it rests on each before the board follows. */
const LIST_REST_MS = 120;
/** From one move to the next the pointer passes over words, and the board does not go back between them. */
const LEAVE_MS = 140;

let now: Glimpse | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Ends listening for a hand that goes on with something else. */
let deaf: (() => void) | undefined;
const listeners = new Set<() => void>();

function put(next: Glimpse | null) {
  clearTimeout(timer);
  deaf?.();
  deaf = undefined;
  if (now === next) return;
  now = next;
  for (const listener of listeners) listener();
}

/** The board is itself again in this very moment. */
const end = () => put(null);
/** A press on a move keeps what the pointer has shown already, so the board does not go back in between. */
const pressed = ({ target }: Event) => {
  if (!(target instanceof Element && target.closest('button.move'))) end();
};

function show(next: Glimpse, byKey: boolean) {
  put(next);
  // With a key one goes from move to move, and with the pointer on a move a key or a press is about the board as it is.
  if (byKey) return;
  window.addEventListener('keydown', end, true);
  window.addEventListener('pointerdown', pressed, true);
  deaf = () => {
    window.removeEventListener('keydown', end, true);
    window.removeEventListener('pointerdown', pressed, true);
  };
}

export const glimpse = {
  now: () => now,
  /** Somebody points at it. With a key they are there already, and do not only pass by. */
  at(next: Glimpse, byKey = false) {
    clearTimeout(timer);
    if (now || byKey) show(next, byKey);
    else timer = setTimeout(() => show(next, byKey), REST_MS);
  },
  /** The same for a row of a list. */
  inList(next: Glimpse, byKey: boolean) {
    clearTimeout(timer);
    if (byKey) show(next, byKey);
    else timer = setTimeout(() => show(next, byKey), LIST_REST_MS);
  },
  /** They have left it. */
  off() {
    clearTimeout(timer);
    if (now) timer = setTimeout(end, LEAVE_MS);
  },
  end,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export const useGlimpse = (): Glimpse | null => useSyncExternalStore(glimpse.subscribe, glimpse.now, glimpse.now);
