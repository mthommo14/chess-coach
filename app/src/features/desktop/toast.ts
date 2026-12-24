// One short message at the foot of the window, with at most one thing to do about it.
import { useSyncExternalStore } from 'react';

export interface Toast {
  readonly id: number;
  readonly text: string;
  readonly tone: 'plain' | 'error';
  readonly action: { readonly label: string; readonly run: () => void } | null;
}

const SHOWN_MS = 5000;
/** One with a button stays long enough to reach it. */
const WITH_ACTION_MS = 10_000;
let toast: Toast | null = null;
let nextId = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: Toast | null) {
  toast = next;
  for (const listener of listeners) listener();
}

/** A newer one replaces it. */
export function showToast(text: string, { tone = 'plain', action = null }: Partial<Pick<Toast, 'tone' | 'action'>> = {}) {
  set({ id: ++nextId, text, tone, action });
  letToastGo();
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
  if (toast) timer = setTimeout(hideToast, toast.action ? WITH_ACTION_MS : SHOWN_MS);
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
  const run = toast?.action?.run;
  hideToast();
  run?.();
}

/** The one that shows. */
export const toastNow = () => toast;
export const useToast = (): Toast | null => useSyncExternalStore(subscribe, toastNow, () => null);
