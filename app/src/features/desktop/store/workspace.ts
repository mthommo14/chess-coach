// The one store behind the workspace. The rules are the pure functions beside this file; here they are applied, kept
// in the browser and handed to the views. Each board has an entry of its own, so two windows do not write over each
// other: a window saves only the boards it has changed, and takes over what another has saved.
import { useSyncExternalStore } from 'react';

import { localId } from '@/lib/ids';

import { accountKey } from '../shell/accounts';
import type { Tab, Workspace } from './model';
import { adopt, follow, indexOf, keptTab, mergeOrder, readIndex, readTab, restore } from './persist';
import { activeTab, change, tabOf } from './tabs';

const INDEX = accountKey('chess-coach.boards.v1');
const BOARD = accountKey('chess-coach.board.v1');
const boardKey = (id: string) => `${BOARD}:${id}`;
const SAVE_MS = 300;

let state: Workspace | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
/** What storage has of each board, and of the row, as far as this window knows. */
const saved = new Map<string, Tab>();
let seen: readonly string[] = [];
const listeners = new Set<() => void>();

export const newId = () => localId('b');

function load(key: string, from: () => Storage = () => window.localStorage): unknown {
  try {
    return JSON.parse(from().getItem(key) ?? 'null');
  } catch {
    return null; // unreadable, or no storage
  }
}

function keep(key: string, value: unknown, to: () => Storage = () => window.localStorage) {
  try {
    to().setItem(key, JSON.stringify(value));
  } catch {
    // Full or blocked: the workspace keeps working, it only will not outlast the page.
  }
}

function forget(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing was kept.
  }
}

function read(): Workspace {
  if (state) return state;
  const index = readIndex(load(INDEX));
  seen = index?.order ?? [];
  // Each window has its own board on show.
  const active = load(INDEX, () => window.sessionStorage);
  state = restore(index, (id) => readTab(load(boardKey(id)), Date.now()), newId(), typeof active === 'string' ? active : null);
  for (const tab of state.tabs) saved.set(tab.id, tab);
  return state;
}

function save() {
  if (timer) clearTimeout(timer);
  timer = null;
  const space = state;
  if (!space) return;
  const all = [...space.tabs, ...space.closed.map((one) => one.tab)];
  for (const tab of all) {
    if (saved.get(tab.id) === tab) continue;
    keep(boardKey(tab.id), keptTab(tab));
    saved.set(tab.id, tab);
  }
  const index = indexOf(space);
  const order = mergeOrder(index.order, seen, readIndex(load(INDEX))?.order ?? []);
  keep(INDEX, { ...index, order });
  keep(INDEX, space.active, () => window.sessionStorage);
  seen = order;
  for (const id of [...saved.keys()]) {
    if (all.some((tab) => tab.id === id)) continue;
    saved.delete(id);
    if (!order.includes(id)) forget(boardKey(id));
  }
}

function set(next: Workspace) {
  state = next;
  for (const listener of listeners) listener();
}

/** Another window has saved something. */
function onStorage({ key, newValue }: StorageEvent) {
  const space = state;
  if (!space || newValue === null || key === null) return;
  if (key === INDEX) {
    const stored = readIndex(load(INDEX));
    if (!stored) return;
    const next = follow(space, seen, stored.order, (id) => readTab(load(boardKey(id)), Date.now(), true));
    seen = stored.order;
    for (const tab of next.tabs) if (!saved.has(tab.id)) saved.set(tab.id, tab);
    if (next !== space) set(next);
    return;
  }
  if (!key.startsWith(`${BOARD}:`)) return;
  const mine = tabOf(space, key.slice(BOARD.length + 1));
  // Something changed here since the last save goes first; it is about to be saved.
  if (!mine || saved.get(mine.id) !== mine) return;
  const theirs = readTab(load(key), Date.now(), true);
  if (!theirs) return;
  const next = adopt(mine, theirs);
  saved.set(mine.id, next);
  set(change(space, mine.id, () => next));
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

export const workspace = {
  get: read,
  tab: (id: string): Tab | null => tabOf(read(), id),
  active: (): Tab => activeTab(read()),
  /** Applies a rule. Nothing is told when it changed nothing. */
  update(how: (space: Workspace) => Workspace) {
    const before = read();
    const after = how(before);
    if (after === before) return;
    set(after);
    timer ??= setTimeout(save, SAVE_MS);
  },
  /** Applies a rule to one board, the active one unless another is named. */
  change(how: (tab: Tab) => Tab, id?: string) {
    workspace.update((space) => change(space, id ?? space.active, how));
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Forgets every board, for when what was kept cannot be drawn, and starts the page again. */
  startFresh() {
    if (timer) clearTimeout(timer);
    timer = null;
    for (const id of new Set([...saved.keys(), ...seen])) forget(boardKey(id));
    forget(INDEX);
    state = null;
    window.location.replace('/');
  },
};

/** The whole workspace. The value is the store's own, so React and its compiler see every change. */
export const useWorkspace = (): Workspace => useSyncExternalStore(workspace.subscribe, read, read);

/** The board on show. */
export const useTab = (): Tab => useSyncExternalStore(workspace.subscribe, workspace.active, workspace.active);
