// The one store behind the workspace. The rules are the pure functions beside this file; here they are applied, kept
// in the browser and handed to the views.
import { useSyncExternalStore } from 'react';

import { localId } from '@/lib/ids';
import { accountKey } from '../shell/accounts';

import type { Tab, Workspace } from './model';
import { parseWorkspace, serialise } from './persist';
import { activeTab, change, tabOf } from './tabs';

const KEY = 'chess-coach.boards.v1';
const SAVE_MS = 300;

let state: Workspace | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

export const newId = () => localId('b');

function read(): Workspace {
  if (state) return state;
  let stored: unknown = null;
  try {
    stored = JSON.parse(window.localStorage.getItem(accountKey(KEY)) ?? 'null');
  } catch {
    // Unreadable or no storage: a fresh board.
  }
  state = parseWorkspace(stored, newId(), Date.now());
  return state;
}

function save() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!state) return;
  try {
    window.localStorage.setItem(accountKey(KEY), JSON.stringify(serialise(state)));
  } catch {
    // Full or blocked: the workspace keeps working, it only will not outlast the page.
  }
}

// A phone can drop a page in the background without another word.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => {
    if (timer) save();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer) save();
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
    state = after;
    for (const listener of listeners) listener();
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
};

/** The whole workspace. The value is the store's own, so React and its compiler see every change. */
export const useWorkspace = (): Workspace => useSyncExternalStore(workspace.subscribe, read, read);

/** The board on show. */
export const useTab = (): Tab => useSyncExternalStore(workspace.subscribe, workspace.active, workspace.active);
