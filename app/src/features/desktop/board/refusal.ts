// Why the last piece did not go where it was put. The board hears of it and the pill says it, so it stands between them.
// It goes away by itself, and with the position.
import { useSyncExternalStore } from 'react';

const SHOWN_MS = 4000;

let now: { readonly fen: string; readonly says: string } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: typeof now) {
  now = next;
  for (const listener of listeners) listener();
}

export function refuse(fen: string, says: string) {
  clearTimeout(timer);
  timer = setTimeout(() => set(null), SHOWN_MS);
  set({ fen, says });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const read = () => now;

/** What was said of a move in this position, while it still counts. */
export function useRefused(fen: string): string | null {
  const refused = useSyncExternalStore(subscribe, read, read);
  return refused?.fen === fen ? refused.says : null;
}
