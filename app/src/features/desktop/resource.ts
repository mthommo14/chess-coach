// Data for the desktop screens: fetched once, shared by every screen, and kept on show while a fresh copy loads. What
// answers.ts has from the last visit stands there at once, and a fresh copy is asked for behind it.
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { ApiError } from '@/api/client';
import { onServerBack, serverNow } from '@/api/server';

import { keepAnswer, keptAnswer, outdate, placeOf } from './answers';

export interface Resource<T> {
  readonly data: T | null;
  readonly error: string | null;
  /** The thing asked for does not exist, so trying again cannot help. */
  readonly missing: boolean;
  /** The server does not do this now, and `error` says until when. */
  readonly later?: boolean;
  readonly loading: boolean;
  /** From the last visit, and nothing has happened here since that changes it. A fresh copy is on its way. */
  readonly kept?: boolean;
  /** Something has happened since that changes it, so it no longer holds. It is all there is until the fresh copy is here. */
  readonly old?: boolean;
}

interface Entry {
  value: Resource<unknown>;
  load: () => Promise<unknown>;
  /** The next reader asks for it: it was never read, is out of date, or could not be read. */
  stale: boolean;
  /** Counts loads, so an answer that was overtaken is dropped. */
  run: number;
  /** What was asked for last, for whoever waits for it. */
  coming: Promise<unknown>;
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

/** `ahead` is when nobody has asked yet, so that nobody has to hear that it went wrong. */
function fetchEntry(key: string, entry: Entry, ahead = false) {
  const run = ++entry.run;
  const place = placeOf(key);
  entry.stale = false;
  if (!entry.value.loading) publish(entry, { ...entry.value, loading: true });
  entry.coming = entry.load();
  entry.coming.then(
    (data) => {
      if (run !== entry.run) return;
      publish(entry, { data, error: null, missing: false, loading: false });
      keepAnswer(key, place, data, entry.stale);
    },
    (error: unknown) => {
      if (run !== entry.run) return;
      const missing = error instanceof ApiError && error.code === 'not_found';
      // Whoever comes next asks again, unless there is nothing to ask for.
      entry.stale = !missing;
      if (ahead && entry.listeners.size === 0) return;
      publish(entry, { ...entry.value, error: error instanceof ApiError ? error.message : 'Something went wrong while loading this.', missing, later: (error instanceof ApiError && error.retryAt !== null) || undefined, loading: false, kept: undefined, old: undefined });
    },
  );
}

function ensure(key: string, load: () => Promise<unknown>): Entry {
  let entry = entries.get(key);
  if (!entry) {
    const kept = keptAnswer(key);
    entry = { value: kept ? { ...EMPTY, data: kept.data, kept: !kept.old, old: kept.old || undefined } : EMPTY, load, stale: true, run: 0, coming: Promise.resolve(null), listeners: new Set() };
    entries.set(key, entry);
  }
  return entry;
}

/** Marks everything whose key starts with `prefix` as out of date, and refetches what is on screen. */
export function invalidate(prefix: string) {
  outdate(prefix);
  for (const [key, entry] of entries) {
    if (!key.startsWith(prefix)) continue;
    entry.stale = true;
    if (entry.value.kept) entry.value = { ...entry.value, kept: undefined };
    if (entry.listeners.size > 0) fetchEntry(key, entry);
    // Whoever looks next sees at once that a fresh copy is on its way.
    else entry.value = { ...entry.value, loading: true };
  }
}

/**
 * Marks everything whose key starts with `prefix` as changed by something that was done here a moment ago and that the
 * server has yet to hear of. What is on its way is from before it too. `invalidate` asks again once the server has heard.
 */
export function outgrow(prefix: string) {
  outdate(prefix);
  for (const [key, entry] of entries) {
    if (!key.startsWith(prefix)) continue;
    entry.stale = true;
    entry.run += 1;
    publish(entry, { ...entry.value, loading: true, kept: undefined, old: true });
  }
}

/** Reads once more what could not be read and is on screen. */
export function readFailed() {
  for (const [key, entry] of entries) {
    if (entry.value.error === null || entry.value.missing) continue;
    entry.stale = true;
    if (entry.listeners.size > 0) fetchEntry(key, entry);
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
  keepAnswer(key, placeOf(key), data, false);
}

/** What is known under a key now, for what is not drawn: something that was pressed. */
export const peek = <T>(key: string): T | null => (entries.get(key)?.value.data ?? null) as T | null;

/** How it stands with what is under a key: what is known, what went wrong, and whether it is on its way. */
export const stateOf = <T>(key: string): Resource<T> => (entries.get(key)?.value ?? EMPTY) as Resource<T>;

export function reload(key: string) {
  const entry = entries.get(key);
  if (entry) fetchEntry(key, entry);
}

/** What every reader does when it arrives: asks for what is missing, out of date, or was not read the last time. */
export function read<T>(key: string, load: () => Promise<T>) {
  const entry = ensure(key, load);
  entry.load = load;
  if (entry.stale) fetchEntry(key, entry);
}

/** Somebody who wants to spare their connection asked the browser for it, and gets nothing that they did not open. */
const spares = () => (globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData === true;

/**
 * Reads what somebody is about to open. It is the same as when they open it, except that nothing is said when it fails:
 * it is asked for again when they do. Only for what is plainly read, because they may never open it. `then` is for what
 * only the answer can name.
 */
export function prefetch<T>(key: string, load: () => Promise<T>, then?: (data: T) => void) {
  if (serverNow().away || spares()) return;
  const entry = ensure(key, load);
  entry.load = load;
  if (entry.stale) fetchEntry(key, entry, true);
  if (then) entry.coming.then(() => entry.value.data !== null && then(entry.value.data as T), () => undefined);
}

/** One thing, for whoever waits for it and does not draw it. It is read once, also when it is on its way already. */
export function readOnce<T>(key: string, load: () => Promise<T>): Promise<T> {
  const entry = ensure(key, load);
  if (entry.value.data !== null) return Promise.resolve(entry.value.data as T);
  if (entry.stale) {
    entry.load = load;
    fetchEntry(key, entry, true);
  }
  return entry.coming as Promise<T>;
}

/** The data behind `key`, loading it when it is missing or out of date. A null key loads nothing. */
export function useResource<T>(key: string | null, load: () => Promise<T>): Resource<T> {
  // One subscription for as long as the key is the same. With another at every drawing nobody would be listening for a
  // moment, and what was made out of date in that moment would not be read again.
  const subscribe = useCallback(
    (listener: () => void) => {
      if (key === null) return () => undefined;
      const entry = ensure(key, load);
      entry.listeners.add(listener);
      return () => {
        entry.listeners.delete(listener);
      };
    },
    // The key names everything `load` depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  const value = useSyncExternalStore(
    subscribe,
    // What the last visit left is there from the first drawing on.
    () => (key === null ? NOTHING : ensure(key, load).value),
    () => (key === null ? NOTHING : EMPTY),
  );
  useEffect(() => {
    if (key !== null) read(key, load);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return value as Resource<T>;
}
