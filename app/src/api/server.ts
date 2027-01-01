// Whether the server answers, whether it is still the one this page came from, and whether its coach can answer. Every
// request says how it went. While the server is away one place asks for it (features/desktop/drive/serverWatch.ts), and
// whoever waits for it is told here when it is back.
import { useSyncExternalStore } from 'react';

import type { Health } from './types';

export interface Server {
  /** The last request reached nobody. */
  readonly away: boolean;
  /** It was replaced by a newer one while this page was open. */
  readonly newer: boolean;
  readonly coach: Health['claude'];
}

let server: Server = { away: false, newer: false, coach: 'unknown' };
/** What the first answer came from. */
let build: string | null = null;
const listeners = new Set<() => void>();
const waiting = new Set<() => void>();

function set(change: Partial<Server>) {
  const next = { ...server, ...change };
  if (next.away === server.away && next.newer === server.newer && next.coach === server.coach) return;
  server = next;
  for (const listener of listeners) listener();
}

/** The version this page came from, or null before the first answer. */
export const buildHere = (): string | null => build;

/** An answer came. `from` is the build that gave it, which something in between does not say. */
export function heard(from: string | null) {
  build ??= from;
  const back = server.away;
  set({ away: false, newer: server.newer || (from !== null && from !== build) });
  if (back) for (const run of waiting) run();
}

/** A request reached nobody. */
export const missed = () => set({ away: true });

export const coachIs = (coach: Health['claude']) => set({ coach });

export const serverNow = (): Server => server;

/** Runs every time the server is back after it was away. */
export function onServerBack(run: () => void): () => void {
  waiting.add(run);
  return () => {
    waiting.delete(run);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useServer = (): Server => useSyncExternalStore(subscribe, serverNow, serverNow);
