// One step back from the table: all the boards of all threads are in sight. It is a way of looking and belongs to no thread,
// so it is not in the store.
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

import { leaveLibrary } from '../../drive/actions';
import { EDGE, type Rect } from '../../geometry';
import { hangingOf } from '../../store/hanging';
import type { Thread } from '../../store/model';
import { activeThread, boardOf, boardOnShow, isBlank, isUntouched, pairOf } from '../../store/threads';
import { workspace } from '../../store/workspace';
import { toBoard } from '../Skips';
import { table } from '../table/things';
import { spreadOf, type Spot } from './all';
import { cards } from './forward';

export interface BackNow {
  /** Another one each time, so that nothing is taken for what is still going away. */
  readonly turn: number;
  /** Where the boards on the table lie among all of them. */
  readonly board: Rect;
  readonly beside: Rect | null;
  /** How far down one looks at first: a thread with many boards can have the one on the table further down. */
  readonly down: number;
}

/** What is seen of it still goes away for as long. `all.css` has the same. */
const GONE_MS = 120;

let now: BackNow | null = null;
let drawn: BackNow | null = null;
/** What is looked for. */
let typed = '';
/** The thread that lay on the table, and the one that did before it was deleted. */
let thread: Thread;
let deleted = '';
/** What had the focus before, and gets it back. */
let from: Element | null = null;
let gone: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const say = () => listeners.forEach((listener) => listener());

function set(next: BackNow | null) {
  now = next;
  clearTimeout(gone);
  if (next) drawn = next;
  else {
    gone = setTimeout(() => {
      drawn = null;
      typed = '';
      say();
    }, GONE_MS);
  }
  say();
}

/**
 * Something else has led to another thread or to a page, and that one is looked at. A thread that was deleted here leads
 * nowhere, and neither does taking that back.
 */
function follow() {
  if (!now) return;
  const space = workspace.get();
  const before = thread;
  thread = activeThread(space);
  const isDeleted = space.closed.some(({ id }) => id === before.id);
  if (isDeleted) deleted = before.id;
  // What is opened from a new thread takes the place of that.
  const isFilled = isUntouched(before) && !isBlank(boardOf(thread));
  if (space.library !== null || (thread.id === before.id ? isFilled : !isDeleted && thread.id !== deleted)) back.close();
}

export const back = {
  now: () => now,
  drawn: () => drawn,
  typed: () => typed,
  open() {
    const plan = table.plan();
    if (now || !plan) return;
    cards.leave();
    from = document.activeElement;
    // Every board of a thread is here, and that of a page is not.
    if (workspace.get().library !== null) leaveLibrary();
    const space = workspace.get();
    const { frame, hold } = plan;
    const { spots } = spreadOf({ frame, hold, threads: hangingOf(space), large: space.active });
    const [board, beside] = (hold === 'table' ? pairOf(activeThread(space)) : null) ?? [boardOnShow(space).id, null];
    const spot = (id: string): Spot => spots.find((one) => one.id === id)!;
    const down = Math.max(0, spot(board).y + spot(board).w - frame.height * 0.7);
    const place = ({ x, y, w }: Spot): Rect => ({ x, y: y - down, w, h: w + EDGE });
    thread = activeThread(space);
    deleted = '';
    typed = '';
    set({ turn: (drawn?.turn ?? 0) + 1, board: place(spot(board)), beside: beside === null ? null : place(spot(beside)), down });
  },
  /** Back to the table, with the board that lies there now. */
  close() {
    if (!now) return;
    cards.leave();
    set(null);
  },
  /** Nothing was chosen, so whoever was somewhere with the keyboard is there again. */
  leave() {
    flushSync(back.close);
    const there = from instanceof HTMLElement && from !== document.body && from.isConnected && !from.closest('[inert]') ? from : toBoard();
    there?.focus({ preventScroll: true });
  },
  type(text: string) {
    if (text === typed) return;
    typed = text;
    say();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

workspace.subscribe(follow);

export const useBack = (): BackNow | null => useSyncExternalStore(back.subscribe, back.now, () => null);
export const useDrawnBack = (): BackNow | null => useSyncExternalStore(back.subscribe, back.drawn, () => null);
export const useTypedBack = (): string => useSyncExternalStore(back.subscribe, back.typed, () => '');
