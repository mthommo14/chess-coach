// The boards as they hang: at the far edge of the table, and one step back all of them. The open thread comes first, and
// the others after it, the one used last first or where a hand has hung them. Pure.
import type { ThreadColor } from '../threads';
import { shownFen, shownMove } from './line';
import type { Board, Thread, Workspace } from './model';
import { aboutOf, boardNames, rowsOf, stateOn, tabNames, titleOf, type ThreadState } from './names';
import { activeThread, boardOf, isUntouched, PUT_AWAY, threadOf } from './threads';

export interface HungBoard {
  readonly id: string;
  readonly name: string;
  /** What it is about, in a few words. */
  readonly about: string;
  readonly state: ThreadState | null;
  readonly fen: string;
  /** As Black sees it. */
  readonly flip: boolean;
  /** The two squares of the last move: "e2e4". */
  readonly last: string | null;
}

export interface HungThread {
  /** For a conversation that this browser has not opened yet it is the one of the server. */
  readonly id: string;
  readonly title: string;
  readonly about: string;
  readonly state: ThreadState | null;
  readonly color: ThreadColor;
  /** By this number it hangs among the others, the largest first. */
  readonly hangs: number;
  /** At least one. */
  readonly boards: readonly HungBoard[];
  /** The board that comes forward with it. */
  readonly active: string;
}

function hungBoard(board: Board, name: string, about: string): HungBoard {
  const last = shownMove(board);
  return { id: board.id, name, about, state: stateOn(board), fen: shownFen(board), flip: board.orientation === 'black', last: last && last.from + last.to };
}

/** The boards of a thread, or of a page, by these names. Each says what it is about by itself. */
export const hungBoards = (thread: Thread, names: readonly string[], now: Date = new Date()): readonly HungBoard[] =>
  thread.boards.map((board, index) => hungBoard(board, names[index]!, aboutOf({ ...thread, boards: [board], active: board.id, asked: null }, now)));

/** Every thread with its boards, in the order they hang in. One that nothing has happened in is only there while it is open. */
export function hangingOf(space: Workspace, now: Date = new Date()): readonly HungThread[] {
  const all = rowsOf(space, now).flatMap((row): readonly HungThread[] => {
    const { id, title, about, state, color, hangs, mini } = row;
    const thread = threadOf(space, id);
    if (thread && id !== space.active && isUntouched(thread)) return [];
    const boards = thread ? hungBoards(thread, tabNames(thread), now) : [{ id, name: title, about, state, fen: mini.fen, flip: mini.orientation === 'black', last: null }];
    return [{ id, title, about, state, color, hangs, boards, active: thread ? boardOf(thread).id : id }];
  });
  // One that was put away from the edge is after all that hang there, by when it was used.
  all.sort((a, b) => b.hangs - a.hangs);
  return [...all.filter(({ id }) => id === space.active), ...all.filter(({ id }) => id !== space.active)];
}

/**
 * The boards that hang first: those of the open thread, or of a page. One alone has the name of its thread, which is said
 * nowhere else on a phone. A page shows one board, and only where it has more of them is there something to choose.
 */
export function hangingFirst(space: Workspace, now: Date = new Date()): readonly HungBoard[] {
  const thread = activeThread(space);
  if (space.library === null) return hungBoards(thread, thread.boards.length === 1 ? [titleOf(thread)] : tabNames(thread), now);
  const { look } = space;
  return look && look.boards.length > 1 ? hungBoards({ ...thread, ...look }, boardNames(look.boards), now) : [];
}

/** Those that hang at the edge beside the open thread. Over a page the open one hangs there too, as the way back to it. */
export const hangingBeside = (space: Workspace, now: Date = new Date()): readonly HungThread[] =>
  hangingOf(space, now).filter(({ id, hangs }) => (id === space.active ? space.library !== null : hangs !== PUT_AWAY));
