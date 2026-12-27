// One short message at the foot of the window, with at most one thing to do about it.
import { useSyncExternalStore } from 'react';

export interface Toast {
  readonly id: number;
  readonly text: string;
  /** The same in a few words, for one that speaks of what is no longer on the board: what is there now needs its buttons. */
  readonly short: string | null;
  readonly tone: 'plain' | 'error';
  readonly action: { readonly label: string; readonly run: () => void } | null;
  /** The thread that it is about, for one that says nothing in any other: "You gave up. Undo" belongs to that game. */
  readonly of: string | null;
}

const SHOWN_MS = 5000;
/** One with a button stays long enough to reach it, and a long one to read it. */
const LONGER_MS = 10_000;
const LONG = 100;
let toast: Toast | null = null;
/** The thread or the page of the library that is open. Null until the page has said it. */
let place: string | null = null;
const isElsewhere = () => place !== null && toast !== null && toast.of !== null && toast.of !== place;
let nextId = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: Toast | null) {
  toast = next;
  for (const listener of listeners) listener();
}

/** A newer one replaces it. */
export function showToast(text: string, { short = null, tone = 'plain', action = null, of = null }: Partial<Pick<Toast, 'short' | 'tone' | 'action' | 'of'>> = {}) {
  set({ id: ++nextId, text, short, tone, action, of });
  letToastGo();
}

/** Another thread or page is open. A message about one thread is there again when somebody comes back to it in time. */
export function toastAt(where: string) {
  if (where === place) return;
  place = where;
  // Nobody is at it any more, if somebody was.
  if (isElsewhere()) letToastGo();
  for (const listener of listeners) listener();
}

export function hideToast() {
  clearTimeout(timer);
  if (toast) set(null);
}

/** It stays while somebody is at it. */
export function holdToast() {
  clearTimeout(timer);
}

/** Its time begins, or begins again. */
export function letToastGo() {
  clearTimeout(timer);
  if (toast) timer = setTimeout(hideToast, toast.action || toast.text.length > LONG ? LONGER_MS : SHOWN_MS);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const UNDO = 'Undo';
export const canUndo = (one: Toast | null): boolean => one?.action?.label === UNDO;

/** What the button of a message does. The message goes with it. */
export function pressToast() {
  const run = toastNow()?.action?.run;
  hideToast();
  run?.();
}

/** The one that shows. */
export const toastNow = (): Toast | null => (isElsewhere() ? null : toast);
export const useToast = (): Toast | null => useSyncExternalStore(subscribe, toastNow, () => null);
