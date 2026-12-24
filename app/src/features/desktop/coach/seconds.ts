// How many whole seconds ago something began, for words that change while one waits.
import { useSyncExternalStore } from 'react';

function often(tick: () => void) {
  const timer = setInterval(tick, 250);
  return () => clearInterval(timer);
}
const never = () => () => undefined;

/** Zero when there is nothing to count from, and for a server whose clock is ahead. */
export function useSeconds(since: string | null | undefined): number {
  const seconds = () => (since ? Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 1000)) : 0);
  return useSyncExternalStore(since ? often : never, seconds, seconds);
}
