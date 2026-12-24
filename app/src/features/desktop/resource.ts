// Data for the desktop screens: fetched once, shared by every screen, and kept on show while a fresh copy loads.
import { useEffect, useSyncExternalStore } from 'react';

import { ApiError } from '@/api/client';
import { onServerBack } from '@/api/server';

export interface Resource<T> {
  readonly data: T | null;
  readonly error: string | null;
  /** The thing asked for does not exist, so trying again cannot help. */
  readonly missing: boolean;
  readonly loading: boolean;
}

interface Entry {
  value: Resource<unknown>;
  load: () => Promise<unknown>;
  /** The next reader asks for it: it was never read, is out of date, or could not be read. */
  stale: boolean;
  /** Counts loads, so an answer that was overtaken is dropped. */
  run: number;
  readonly listeners: Set<() => void>;
}

const EMPTY: Resource<never> = { data: null, error: null, missing: false, loading: true };
/** Nothing was asked for, so nothing is on its way. */
const NOTHING: Resource<never> = { ...EMPTY, loading: false };
const entries = new Map<string, Entry>();

function publish(entry: Entry, value: Resource<unknown>) {
  entry.value = value;
  for (const listener of entry.listeners) listener();
}

function fetchEntry(entry: Entry) {
  const run = ++entry.run;
  entry.stale = false;
  if (!entry.value.loading) publish(entry, { ...entry.value, loading: true });
  entry.load().then(
    (data) => {
      if (run === entry.run) publish(entry, { data, error: null, missing: false, loading: false });
    },
    (error: unknown) => {
      if (run !== entry.run) return;
      const missing = error instanceof ApiError && error.code === 'not_found';
      // Whoever comes next asks again, unless there is nothing to ask for.
      entry.stale = !missing;
      publish(entry, { ...entry.value, error: error instanceof ApiError ? error.message : 'Something went wrong while loading this.', missing, loading: false });
    },
  );
}

function ensure(key: string, load: () => Promise<unknown>): Entry {
  let entry = entries.get(key);
  if (!entry) {
    entry = { value: EMPTY, load, stale: true, run: 0, listeners: new Set() };
    entries.set(key, entry);
  }
  return entry;
}

/** Marks everything whose key starts with `prefix` as out of date, and refetches what is on screen. */
export function invalidate(prefix: string) {
  for (const [key, entry] of entries) {
    if (!key.startsWith(prefix)) continue;
    entry.stale = true;
    if (entry.listeners.size > 0) fetchEntry(entry);
    // Whoever looks next sees at once that a fresh copy is on its way.
    else entry.value = { ...entry.value, loading: true };
  }
}

/** Reads once more what could not be read and is on screen. */
export function readFailed() {
  for (const entry of entries.values()) {
    if (entry.value.error === null || entry.value.missing) continue;
    entry.stale = true;
    if (entry.listeners.size > 0) fetchEntry(entry);
  }
}

// What failed while the server was away is read as soon as it is back.
onServerBack(readFailed);

/** Puts something newer under its key that came another way, such as the answer to a change. */
export function provide<T>(key: string, data: T) {
  const entry = ensure(key, () => Promise.resolve(data));
  entry.run += 1;
  entry.stale = false;
  publish(entry, { data, error: null, missing: false, loading: false });
}

/** What is known under a key now, for what is not drawn: something that was pressed. */
export const peek = <T>(key: string): T | null => (entries.get(key)?.value.data ?? null) as T | null;

/** How it stands with what is under a key: what is known, what went wrong, and whether it is on its way. */
export const stateOf = <T>(key: string): Resource<T> => (entries.get(key)?.value ?? EMPTY) as Resource<T>;

export function reload(key: string) {
  const entry = entries.get(key);
  if (entry) fetchEntry(entry);
}

/** What every reader does when it arrives: asks for what is missing, out of date, or was not read the last time. */
export function read<T>(key: string, load: () => Promise<T>) {
  const entry = ensure(key, load);
  entry.load = load;
  if (entry.stale) fetchEntry(entry);
}

/** The data behind `key`, loading it when it is missing or out of date. A null key loads nothing. */
export function useResource<T>(key: string | null, load: () => Promise<T>): Resource<T> {
  const value = useSyncExternalStore(
    (listener) => {
      if (key === null) return () => undefined;
      const entry = ensure(key, load);
      entry.listeners.add(listener);
      return () => {
        entry.listeners.delete(listener);
      };
    },
    () => (key === null ? NOTHING : stateOf(key)),
    () => (key === null ? NOTHING : EMPTY),
  );
  useEffect(() => {
    if (key !== null) read(key, load);
    // The key names everything `load` depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return value as Resource<T>;
}
