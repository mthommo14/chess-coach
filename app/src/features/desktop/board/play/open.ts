// The ways to a new game and to a position that is set up by hand, both on the page of Play, and the one window that the
// board still has: it asks about a pasted game.
import { useSyncExternalStore } from 'react';

import type { ReadGame } from '@/api/types';

import { toBoard } from '../../shell/Skips';
import { shownFen } from '../../store/line';
import type { Workspace } from '../../store/model';
import { activeThread, boardOf, openLibrary } from '../../store/threads';
import { workspace } from '../../store/workspace';
import { beginSetting } from './setting';
import { want, wantAnew } from './wanted';
import { isSetUp } from './wishes';

/** Where on the page of Play a position is set up. */
export const SET_UP = 'setup';
export const isSettingUp = ({ library, at }: Workspace): boolean => library === 'play' && at === SET_UP;

const go = (at: string | null) => workspace.update((space) => openLibrary(space, 'play', at));

/** A position that somebody has put on the board is there to be played. */
const begins = () => (isSetUp(boardOf(activeThread(workspace.get()))) ? 'here' : 'start');

export function newGame() {
  wantAnew(begins());
  go(null);
}
export function newGameForTwo() {
  wantAnew(begins(), { against: 'person' });
  go(null);
}
/** A game from this position, with everything else as it was chosen. */
export function newGameFrom(fen: string) {
  want({ from: 'own', own: fen });
  go(null);
}

/** What stands on the board of the thread, also under a page. */
export const fenOnTable = (): string => shownFen(boardOf(activeThread(workspace.get())));

export function setUp() {
  beginSetting(fenOnTable(), 'board');
  go(SET_UP);
}
export function setUpForGame(fen: string) {
  beginSetting(fen, 'game');
  go(SET_UP);
}

// ---------- the window ----------

/** What has to be known of a pasted game that is on a board. */
export interface Asked {
  readonly read: ReadGame;
  readonly board: string;
}

let open: Asked | null = null;
const listeners = new Set<() => void>();

function set(next: Asked | null) {
  open = next;
  for (const listener of listeners) listener();
}

export const askAbout = (read: ReadGame, board: string) => set({ read, board });
export const closeWindow = () => set(null);

/** Goes to the board that has just come, when what was pressed for it is gone. */
export const focusBoard = () =>
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) toBoard()?.focus({ preventScroll: true });
  });

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useOpen = (): Asked | null => useSyncExternalStore(subscribe, () => open, () => null);
