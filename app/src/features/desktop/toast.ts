import { useSyncExternalStore } from 'react';

export interface Toast {
  readonly id: number;
  readonly text: string;
  readonly tone: 'plain' | 'error';
}

const SHOWN_MS = 4500;
let toast: Toast | null = null;
let nextId = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: Toast | null) {
  toast = next;
  for (const listener of listeners) listener();
}

/** One short message at the foot of the window. A newer one replaces it. */
export function showToast(text: string, tone: Toast['tone'] = 'plain') {
  if (timer) clearTimeout(timer);
  set({ id: ++nextId, text, tone });
  timer = setTimeout(() => set(null), SHOWN_MS);
}

export function useToast(): Toast | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => toast,
    () => null,
  );
}
