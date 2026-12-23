// Where one is in the app: a new thread, a thread, or a page of the library with what it has open. The browser's Back and
// Forward go from one of these to the next, and each has an address. Pure; shell/history.ts tells the browser.
import type { LibraryView, Thread, Workspace } from './model';
import { LIBRARIES } from './persist';
import { activeThread, isUntouched, newThread, openLibrary, openThread, threadOf } from './threads';

export interface Spot {
  /** The thread on show, also under a page of the library. */
  readonly thread: string;
  /** Nothing has happened in that thread, so any other one like it is the same place. */
  readonly fresh: boolean;
  readonly library: LibraryView | null;
  readonly at: string | null;
}

/** What is only typed so far makes no other place of it. */
const isFresh = (thread: Thread): boolean => isUntouched({ ...thread, draft: '' });

export function spotOf(space: Workspace): Spot {
  const thread = activeThread(space);
  const { library, at } = space;
  return { thread: thread.id, fresh: library === null && isFresh(thread), library, at };
}

export function isSame(a: Spot, b: Spot): boolean {
  if (a.library !== b.library || a.at !== b.at || a.fresh !== b.fresh) return false;
  return a.library !== null || a.fresh || a.thread === b.thread;
}

/** The way out of a page: to what it was entered from, or to the thread under it. */
function isWayOut(from: Spot, to: Spot): boolean {
  if (from.library === null) return false;
  if (to.library === null) return to.thread === from.thread;
  return to.library === from.library && from.at !== null && (to.at === null || from.at.startsWith(`${to.at}/`));
}

/**
 * How the browser hears of a change of place. `before` is where its Back would lead. A way out that leads there is that
 * same Back, and a place that is gone gives way to the next one.
 */
export function stepTo(from: Spot, to: Spot, before: Spot | null, space: Workspace): 'push' | 'replace' | 'back' {
  if (from.library === null && (threadOf(space, from.thread) === null || (to.fresh && to.thread === from.thread))) return 'replace';
  return before && isSame(before, to) && isWayOut(from, to) ? 'back' : 'push';
}

/** Goes there. Null when it is a thread that is gone. */
export function goTo(space: Workspace, spot: Spot, ids: { readonly thread: string; readonly board: string }, now: number): Workspace | null {
  const thread = threadOf(space, spot.thread);
  if (spot.library !== null) {
    const there = openLibrary(space, spot.library, spot.at);
    return thread && there.active !== thread.id ? { ...there, active: thread.id } : there;
  }
  if (spot.fresh && !(thread && isFresh(thread))) return newThread(space, ids, now);
  return thread && openThread(space, thread.id);
}

// ---------- addresses ----------

const THREAD = 'thread';
/** A colon can stand in an address as it is. */
const encode = (part: string) => encodeURIComponent(part).replace(/%3A/g, ':');

/** A thread goes by its id, which says nothing. Words that were looked up are left out: they are the player's own. */
export function addressOf({ thread, fresh, library, at }: Spot): string {
  if (library === null) return fresh ? '/' : `/${THREAD}/${encode(thread)}`;
  return `/${[library, ...(at === null || at.startsWith('?') ? [] : at.split('/'))].map(encode).join('/')}`;
}

export const START: Spot = { thread: '', fresh: true, library: null, at: null };

/** The place at an address, or null for the address of the app alone: then the page goes on where it was. */
export function readAddress(path: string): Spot | null {
  let parts: string[];
  try {
    parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return START;
  }
  const [first, ...rest] = parts;
  if (first === undefined) return null;
  if (first === THREAD) return rest[0] ? { thread: rest[0], fresh: false, library: null, at: null } : START;
  const library = LIBRARIES.find((view) => view === first);
  return library ? { thread: '', fresh: false, library, at: rest.join('/') || null } : START;
}
