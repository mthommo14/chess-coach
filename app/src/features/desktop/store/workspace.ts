// The one store behind the workspace. The rules are the pure functions beside this file; here they are applied, kept
// in the browser and handed to the views. Each thread has an entry of its own, so two windows do not write over each
// other: a window saves only the threads it has changed, and takes over what another has saved. Where both have changed
// the same thread, each board and each other thing of it is taken from the window that changed it. What the other
// devices of the player have done comes in through `bring` (drive/carry.ts).
import { createContext, useContext, useSyncExternalStore } from 'react';

import { becomePlayer, keyFor } from '@/api/player';
import { progressKey, readProgress } from '@/features/puzzle/setProgress';
import { localId } from '@/lib/ids';

import { showToast } from '../toast';
import { asNew, goneIn, isAhead, stamped, withoutItems } from './carry';
import { lastHand } from './hands';
import type { Board, Thread, Workspace } from './model';
import { adopt, follow, indexOf, keptThread, mergeOrder, readHeard, readIndex, readThread, restore, withOwn, type Heard, type Index } from './persist';
import { activeThread, boardOnShow, changeBoard, changeThread, homeOf, isLooking, threadOf } from './threads';
import { BOARD_1, INDEX_1, readRow, threadsFrom } from './version1';

/** Under these names a browser has the threads of a player, and what it has heard of them. Each thread has an entry of its own besides. */
const [INDEX, HEARD] = ['chess-coach.threads.v2', 'chess-coach.carried.v1'];
export const THREADS_KEYS: readonly string[] = [INDEX, HEARD, INDEX_1];

// Each player's own. Where none is named it is the one the page is about, worked out when it is used: a first visit ends
// in the same page with a player.
type Whose = string | null | undefined;
const indexKey = (player?: Whose) => keyFor(INDEX, player);
const heardKey = (player?: Whose) => keyFor(HEARD, player);
const threadKey = (id: string, player?: Whose) => `${keyFor('chess-coach.thread.v2', player)}:${id}`;
const SAVE_MS = 300;

let state: Workspace | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Each thread as this window knows storage to have it: the thread itself, and what is written there. */
const saved = new Map<string, { readonly thread: Thread; readonly text: string }>();
let seen: readonly string[] = [];
/** What version 1 left behind, until everything in it has been saved as threads. */
let leftovers: readonly string[] = [];
let toldFull = false;
/** Everything that is open here is written down, as far as it was when it was last saved. */
let whole = true;
/** Somebody has signed out. The page goes in a moment, and until then nothing is written down any more. */
let over = false;
const listeners = new Set<() => void>();

export const newId = () => localId('b');
const freshIds = () => ({ thread: localId('t'), board: newId() });

function load(key: string, from: () => Storage = () => window.localStorage): unknown {
  try {
    return JSON.parse(from().getItem(key) ?? 'null');
  } catch {
    return null; // unreadable, or no storage
  }
}

/** False when there is no room, or no storage at all. */
function keep(key: string, text: string, to: () => Storage = () => window.localStorage): boolean {
  try {
    to().setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

function forget(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing was kept.
  }
}

const textOf = (thread: Thread) => JSON.stringify(keptThread(thread));

const noteSaved = (thread: Thread) => saved.set(thread.id, { thread, text: textOf(thread) });

function readKept(id: string): Thread | null {
  const thread = readThread(load(threadKey(id)))?.thread ?? null;
  if (thread) noteSaved(thread);
  return thread;
}

/** What is written down of a player's threads. `before` are the entries of version 1, where there is nothing newer. */
function writtenOf(player: Whose, now: number): { readonly index: Index | null; readonly threads: readonly Thread[]; readonly before: readonly string[] } {
  const index = readIndex(load(indexKey(player)));
  if (index) return { index, threads: index.order.flatMap((id) => readThread(load(threadKey(id, player)))?.thread ?? []), before: [] };
  const row = readRow(load(keyFor(INDEX_1, player)));
  if (!row) return { index, threads: [], before: [] };
  const boardKey = (id: string) => `${keyFor(BOARD_1, player)}:${id}`;
  return {
    index: { version: 2, order: [], active: row.active ?? '', library: row.library, at: null, draft: '', visits: 0 },
    threads: threadsFrom(row, (id) => load(boardKey(id)), newId, now),
    before: [...row.order.map(boardKey), keyFor(INDEX_1, player)],
  };
}

function read(): Workspace {
  if (state) return state;
  const now = Date.now();
  // Each window has its own thread on show.
  const active = load(indexKey(), () => window.sessionStorage);
  const mine = typeof active === 'string' ? active : null;
  const { index, threads, before } = writtenOf(undefined, now);
  state = restore(index, threads, freshIds(), now, mine);
  leftovers = before;
  if (before.length > 0) later();
  else {
    seen = index?.order ?? [];
    threads.forEach(noteSaved);
  }
  return state;
}

// ---------- keeping it ----------

/** Kept only so that the next page begins sooner: the answers, the first screen, its pieces and what Stockfish found. All of it is made again. */
const SPARE = ['chess-coach.answer:', 'chess-coach.first-screen.', 'chess-coach.pieces.', 'chess-coach.found.'];

function forgetSpare(): boolean {
  try {
    const { localStorage } = window;
    const all = Array.from({ length: localStorage.length }, (_, at) => localStorage.key(at) ?? '').filter((key) => SPARE.some((name) => key.startsWith(name)));
    all.forEach(forget);
    return all.length > 0;
  } catch {
    return false; // no storage at all
  }
}

/** What can be had again goes, and then the words that the server has too, from the threads used longest ago. Nothing goes that is only here. */
function makeRoom(space: Workspace): boolean {
  if (forgetSpare()) return true;
  for (const thread of [...space.threads].sort((a, b) => a.used - b.used)) {
    const there = saved.get(thread.id);
    if (!there || thread.id === space.active || isAhead(there.thread)) continue;
    const { items, ...rest } = JSON.parse(there.text) as ReturnType<typeof keptThread>;
    if (items.length === 0) continue;
    const text = JSON.stringify({ ...rest, carried: withoutItems(rest.carried), items: [] });
    if (!keep(threadKey(thread.id), text)) continue;
    saved.set(thread.id, { thread: there.thread, text });
    return true;
  }
  return false;
}

function keepThread(space: Workspace, thread: Thread): boolean {
  const there = saved.get(thread.id);
  if (there?.thread === thread) return true;
  const text = textOf(thread);
  if (there?.text !== text) while (!keep(threadKey(thread.id), text)) if (!makeRoom(space)) return false;
  saved.set(thread.id, { thread, text });
  return true;
}

function save() {
  if (timer) clearTimeout(timer);
  timer = null;
  const space = state;
  if (!space || over) return;
  const kept = space.threads.map((thread) => keepThread(space, thread));
  const index = indexOf(space);
  const order = mergeOrder(index.order, seen, readIndex(load(indexKey()))?.order ?? []);
  const listed = keep(indexKey(), JSON.stringify({ ...index, order }));
  whole = listed && kept.every(Boolean);
  keep(indexKey(), JSON.stringify(space.active), () => window.sessionStorage);
  seen = order;
  for (const id of [...saved.keys()]) {
    if (threadOf(space, id)) continue;
    saved.delete(id);
    if (!order.includes(id)) forget(threadKey(id));
  }
  // What the server has as well is no loss when this page is closed.
  if (listed && space.threads.every((thread, at) => kept[at] || !isAhead(thread))) {
    for (const key of leftovers) forget(key);
    leftovers = [];
    toldFull = false;
  } else if (!toldFull) {
    toldFull = true;
    showToast('This browser has no room left to keep your threads. They stay until you close this page.', { tone: 'error' });
  }
}

function later() {
  timer ??= setTimeout(save, SAVE_MS);
}

/** As if nothing had been read or saved yet. What is kept in the browser stays. */
function forgetHere() {
  if (timer) clearTimeout(timer);
  timer = null;
  saved.clear();
  seen = [];
  leftovers = [];
  state = null;
}

/** What is kept in the browser for this player goes too. */
function forgetAll() {
  for (const id of new Set([...saved.keys(), ...seen])) forget(threadKey(id));
  for (const key of leftovers) forget(key);
  forget(indexKey());
  forget(heardKey());
  forgetHere();
}

/** What this browser has heard of a player's threads on the server. It is written down at once, and after the threads that it is about. */
function heardOf(player?: Whose) {
  const heard = (): Heard => readHeard(load(heardKey(player)));
  const hear = (how: (before: Heard) => Heard) => {
    const before = heard();
    const after = how(before);
    if (after !== before && !over) keep(heardKey(player), JSON.stringify(after));
  };
  return { heard, hear };
}
const { heard, hear } = heardOf();

function set(next: Workspace) {
  state = next;
  for (const listener of listeners) listener();
}

/** Another window has saved something. */
function onStorage({ key, newValue }: StorageEvent) {
  const space = state;
  if (!space || newValue === null || key === null) return;
  if (key === indexKey()) {
    const stored = readIndex(load(key));
    if (!stored) return;
    const next = follow(space, seen, stored.order, readKept);
    seen = stored.order;
    if (next !== space) set(next);
    return;
  }
  if (!key.startsWith(threadKey(''))) return;
  const mine = threadOf(space, key.slice(threadKey('').length));
  const written = mine && readThread(load(key));
  if (!mine || !written) return;
  const theirs = adopt(mine, written, (set) => readProgress(load(keyFor(progressKey(set)))));
  // What changed here since the last save stays, and is saved next with what the other window changed.
  const base = saved.get(mine.id)?.thread ?? mine;
  const next = base === mine ? theirs : withOwn(base, mine, theirs);
  saved.set(mine.id, { thread: theirs, text: newValue });
  set(changeThread(space, mine.id, () => next));
  if (next !== theirs) later();
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', onStorage);
  // A phone can drop a page in the background without another word.
  const flush = () => {
    if (timer) save();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

// ---------- for everything else ----------

const onShow = () => boardOnShow(read());
const activeOne = () => activeThread(read());

export const workspace = {
  get: read,
  thread: (id: string): Thread | null => threadOf(read(), id),
  /** The thread on show, also when a page of the library lies over it. */
  active: activeOne,
  /** The board on show, which can be one of the open page of the library. */
  onShow,
  /** Any board, of a thread or of the open page. */
  board(id: string): Board | null {
    const space = read();
    const home = isLooking(space) && space.look.boards.some((board) => board.id === id) ? space.look : homeOf(space, id);
    return home?.boards.find((board) => board.id === id) ?? null;
  },
  /** Applies a rule. Nothing is told when it changed nothing. */
  update(how: (space: Workspace) => Workspace) {
    const before = read();
    const after = how(before);
    if (after === before) return;
    const { gone, back } = goneIn(before, after);
    if (gone.length + back.length > 0) hear((was) => ({ ...was, gone: [...was.gone.filter((id) => !gone.includes(id) && !back.includes(id)), ...gone] }));
    set(stamped(before, after, lastHand()));
    later();
  },
  /** Applies what the server says of the threads. Nobody has changed anything here. */
  bring(how: (space: Workspace) => Workspace) {
    const before = read();
    const after = how(before);
    if (after === before) return;
    set(after);
    later();
  },
  heard,
  hear,
  /** Applies a rule to one board, the one on show unless another is named. */
  change(how: (board: Board) => Board, id?: string) {
    workspace.update((space) => changeBoard(space, id ?? boardOnShow(space).id, how));
  },
  /** Applies a rule to one thread, the active one unless another is named. */
  changeThread(how: (thread: Thread) => Thread, id?: string) {
    workspace.update((space) => changeThread(space, id ?? space.active, how));
  },
  /** Before another window goes on in it: everything that changed here is written down now. Whether all of it is. */
  keepNow(): boolean {
    if (timer) save();
    return whole;
  },
  /** The conversation that another window has begun in this thread, also when the news of it has not arrived here. */
  hearSession(id: string) {
    const session = readThread(load(threadKey(id)))?.thread.chat.sessionId;
    if (session) workspace.changeThread((thread) => (thread.chat.sessionId ? thread : { ...thread, chat: { ...thread.chat, sessionId: session } }), id);
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Forgets every thread, for when what was kept cannot be drawn, and starts the page again. */
  startFresh() {
    forgetAll();
    // What cannot be drawn can be on the server too.
    hear((was) => ({ ...was, rev: null }));
    window.location.replace('/');
  },
  /** Before everything that is kept here goes, because somebody signs out: from here on nothing is written down. */
  end() {
    over = true;
  },
  /** Whether this browser has threads of the player the page is about. */
  isKept: (): boolean => readIndex(load(indexKey())) !== null || readRow(load(keyFor(INDEX_1))) !== null,
  /** Goes on in the same page as another player, with the threads this browser has of theirs. */
  openAs(player: string | null) {
    if (timer) save();
    forgetHere();
    becomePlayer(player);
    set(read());
  },
  /** What is open now is this player's from here on: a first visit has ended, or its end is taken back. */
  handTo(player: string | null) {
    const space = asNew(read());
    forgetAll();
    becomePlayer(player);
    set(space);
    save();
  },
};

/** The threads of a player for what goes to the server and comes from it, wherever this browser has them. */
export type Shelf = Pick<typeof workspace, 'get' | 'thread' | 'bring' | 'heard' | 'hear' | 'keepNow'>;

/**
 * The threads that are written down for a player the page is not about. Another window can be open on them, so they are
 * read each time they are asked for, and what a rule changes is written down at once.
 */
export function shelfOf(player: string | null): Shelf {
  const write = (key: string, text: string) => !over && (keep(key, text) || (forgetSpare() && keep(key, text)));
  const get = (): Workspace => {
    const { index, threads } = writtenOf(player, Date.now());
    return restore(index, threads, freshIds(), Date.now());
  };
  const ids = ({ threads }: Workspace) => threads.map((thread) => thread.id);
  /** False when there is no room for it. */
  const put = (was: Workspace | null, space: Workspace): boolean => {
    const changed = space.threads.filter((thread) => !was?.threads.includes(thread));
    if (!changed.every((thread) => write(threadKey(thread.id, player), textOf(thread)))) return false;
    const gone = was ? ids(was).filter((id) => threadOf(space, id) === null) : [];
    if (was && gone.length === 0 && space.threads.length === was.threads.length) return true;
    const order = mergeOrder(ids(space), was ? ids(was) : [], readIndex(load(indexKey(player)))?.order ?? []);
    if (!write(indexKey(player), JSON.stringify({ ...indexOf(space), order }))) return false;
    for (const id of gone) forget(threadKey(id, player));
    return true;
  };
  // Reading version 1 names its threads anew each time, and the server is told of a thread by its name.
  const { index, threads, before } = writtenOf(player, Date.now());
  if (threads.length > 0 && before.length > 0 && put(null, restore(index, threads, freshIds(), Date.now()))) before.forEach(forget);
  return {
    get,
    thread: (id) => readThread(load(threadKey(id, player)))?.thread ?? null,
    bring(how) {
      const was = get();
      const space = how(was);
      if (space !== was) put(was, space);
    },
    ...heardOf(player),
    keepNow: () => true,
  };
}

/** The whole workspace. The value is the store's own, so React and its compiler see every change. */
export const useWorkspace = (): Workspace => useSyncExternalStore(workspace.subscribe, read, read);

/** The thread on show. */
export const useThread = (): Thread => useSyncExternalStore(workspace.subscribe, activeOne, activeOne);

/** Everything inside is about this board, by its id. Null is the one on show, whichever that is. */
export const OnBoard = createContext<string | null>(null);

/** The board this part of the page is about: the one on show, or one of the two that lie beside each other. */
export function useBoard(): Board {
  const id = useContext(OnBoard);
  const mine = () => (id === null ? null : workspace.board(id)) ?? onShow();
  return useSyncExternalStore(workspace.subscribe, mine, mine);
}
