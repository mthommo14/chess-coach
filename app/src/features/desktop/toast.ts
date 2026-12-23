// One short message at the foot of the window, with at most one thing to do about it.
import { useSyncExternalStore } from 'react';

export interface Toast {
  readonly id: number;
  readonly text: string;
  readonly tone: 'plain' | 'error';
  readonly action: { readonly label: string; readonly run: () => void } | null;
}

const SHOWN_MS = 4500;
/** One with a button stays long enough to reach it. */
const WITH_ACTION_MS = 9000;
let toast: Toast | null = null;
let nextId = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: Toast | null) {
  toast = next;
  for (const listener of listeners) listener();
}

/** A newer one replaces it. */
export function showToast(text: string, { tone = 'plain', action = null }: Partial<Pick<Toast, 'tone' | 'action'>> = {}) {
  if (timer) clearTimeout(timer);
  set({ id: ++nextId, text, tone, action });
  timer = setTimeout(hideToast, action ? WITH_ACTION_MS : SHOWN_MS);
}

export function hideToast() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (toast) set(null);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useToast = (): Toast | null => useSyncExternalStore(subscribe, () => toast, () => null);
