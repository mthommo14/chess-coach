// The server's latest summary of each puzzle set (how many puzzles were attempted and solved
// first try), shared by the set list and the puzzle set cards in the chat.
import { useSyncExternalStore } from 'react';

import { api } from '@/api/client';
import type { PuzzleSetSummary } from '@/api/types';

const summaries = new Map<string, PuzzleSetSummary>();
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;

/** Keeps summaries fetched elsewhere, for example by the set list. */
export function rememberSetSummaries(list: readonly PuzzleSetSummary[]) {
  for (const summary of list) summaries.set(summary.id, summary);
  for (const listener of listeners) listener();
}

/** Fetches every set's summary; failures are ignored and the last known values stay. */
export function refreshSetSummaries(): Promise<void> {
  inFlight ??= api
    .puzzleSets()
    .then(rememberSetSummaries, () => undefined)
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The latest summary of a set, or `fallback` (for example from the chat event) until one arrives. */
export function useSetSummary(fallback: PuzzleSetSummary): PuzzleSetSummary {
  // The snapshot is the value itself, so React (and its compiler) sees every change.
  const latest = useSyncExternalStore(subscribe, () => summaries.get(fallback.id) ?? null, () => null);
  return latest ?? fallback;
}
