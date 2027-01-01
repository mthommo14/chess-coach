// Starting, going to, naming and deleting threads, and the boards in them. Pure: every function gives back a new
// workspace, or the same one when there is nothing to change.
import { IDLE_TURN, INITIAL_CHAT_STATE } from '@/features/chat/chatReducer';

import { plainName } from '../format';
import { nextColor, type ThreadColor } from '../threads';
import { isShowing, rest } from './layers';
import { hold } from './line';
import { freeBoard, type Board, type LibraryView, type Line, type Look, type PageLook, type Pair, type Subject, type Thread, type Workspace } from './model';
import { hasBegun } from './play';
import { keptItems, pendingOf } from './words';

/** Deleted threads that can still be brought back. */
const KEPT_CLOSED = 5;
/** As long as the server takes for a name. */
const LONGEST_NAME = 80;

// ---------- finding ----------

export const threadOf = (space: Workspace, id: string): Thread | null => space.threads.find((thread) => thread.id === id) ?? null;
export const activeThread = (space: Workspace): Thread => threadOf(space, space.active) ?? space.threads[0]!;
export const boardOf = (place: Pick<Look, 'boards' | 'active'>): Board => place.boards.find((board) => board.id === place.active) ?? place.boards[0]!;

/** The thread that has this board. */
export const homeOf = (space: Workspace, board: string): Thread | null => space.threads.find((thread) => thread.boards.some((one) => one.id === board)) ?? null;

/** Whether the board on show belongs to the open page of the library. */
export const isLooking = (space: Workspace): space is Workspace & { readonly look: PageLook } => space.library !== null && space.look !== null;

/** The board on show, and the others beside it: the page's own while the library shows some, otherwise the thread's. */
export const placeOf = (space: Workspace): Look => (isLooking(space) ? space.look : activeThread(space));

export const boardOnShow = (space: Workspace): Board => boardOf(placeOf(space));

const sameSubject = (a: Subject, b: Subject): boolean => a.kind !== 'play' && a.kind === b.kind && a.id === (b as typeof a).id;

/** The thread that is about this game, set, lesson or note already, with the board it is on. */
export function findSubject(space: Pick<Workspace, 'threads'>, subject: Subject): { readonly thread: Thread; readonly board: Board } | null {
  // A note can have several boards, and the first stands for all of them.
  for (const thread of space.threads) {
    const board = thread.boards.find((one) => sameSubject(one.subject, subject));
    if (board) return { thread, board };
  }
  return null;
}

/** The colour that whatever begins next will have: it takes the place of a thread that nothing has happened in. */
export const colorToCome = (space: Pick<Workspace, 'threads'>): ThreadColor => space.threads.find(isUntouched)?.color ?? nextColor(space.threads);

/**
 * The colour of the board: the thread's, or on a page of the library the one that everything on it has, large and small.
 * What has a thread already gets that thread's colour when it is opened, and not while one goes through a list.
 */
export const tintOf = (space: Workspace): ThreadColor => (isLooking(space) ? colorToCome(space) : activeThread(space).color);

/**
 * The two boards that lie beside each other, or null. They do while one of them is on show: another board of the thread
 * lies there alone, and the two are there again when the player comes back to either. They lie in the order in which they
 * hang at the edge, the first at the left.
 */
export function pairOf({ boards, active, pair }: Pick<Thread, 'boards' | 'active' | 'pair'>): Pair | null {
  if (!pair?.includes(active)) return null;
  const [left, right] = boards.filter(({ id }) => pair.includes(id));
  return left && right ? [left.id, right.id] : null;
}

/** Nothing has happened in it, so it is no loss, and the next thing to be opened can have its place. */
export const isUntouched = (thread: Thread): boolean =>
  thread.name === null && thread.chat.items.length === 0 && thread.chat.sessionId === null && thread.draft.trim() === '' && thread.choices === null && thread.boards.length === 1 && isBlank(thread.boards[0]!);

/** Nothing has happened on it, and it is about nothing. */
export const isBlank = (board: Board): boolean => board.subject.kind === 'play' && board.subject.label === null && !hasBegun(board) && !board.trial && !board.show;

// ---------- changing ----------

export function changeThread(space: Workspace, id: string, how: (thread: Thread) => Thread): Workspace {
  const before = threadOf(space, id);
  if (!before) return space;
  const after = how(before);
  return after === before ? space : { ...space, threads: space.threads.map((thread) => (thread === before ? after : thread)) };
}

function changeIn<Place extends Look>(place: Place, id: string, how: (board: Board) => Board): Place {
  const before = place.boards.find((board) => board.id === id);
  if (!before) return place;
  const after = how(before);
  return after === before ? place : { ...place, boards: place.boards.map((board) => (board === before ? after : board)) };
}

/** Changes one board, wherever it is. */
export function changeBoard(space: Workspace, id: string, how: (board: Board) => Board): Workspace {
  if (space.look?.boards.some((board) => board.id === id)) {
    const look = changeIn(space.look, id, how);
    return look === space.look ? space : { ...space, look };
  }
  const home = homeOf(space, id);
  return home ? changeThread(space, home.id, (thread) => changeIn(thread, id, how)) : space;
}

/** A board that is not on show plays nothing by itself. */
const pause = (board: Board): Board => {
  const held = hold(board);
  return held.show?.playing ? { ...held, show: { ...held.show, playing: false } } : held;
};

function paused(thread: Thread): Thread {
  const boards = thread.boards.map(pause);
  return boards.every((board, index) => board === thread.boards[index]) ? thread : { ...thread, boards };
}

/**
 * Something has happened in it, so it goes to the top of the list, and from where a hand had hung it to the front. Only
 * looking at one does not move it.
 */
export function touch(space: Workspace, id: string, now: number): Workspace {
  const visits = Math.max(space.visits + 1, now);
  return { ...changeThread(space, id, (thread) => ({ ...thread, used: visits, hangs: null })), visits };
}

// ---------- threads ----------

export const makeThread = (id: string, color: ThreadColor, boards: readonly Board[], set: Partial<Thread> = {}): Thread => ({
  id,
  color,
  name: null,
  boards,
  active: boards[0]!.id,
  pair: null,
  chat: { ...INITIAL_CHAT_STATE, turn: IDLE_TURN },
  words: 'here',
  cut: null,
  acted: null,
  unshared: false,
  asked: null,
  draft: '',
  choices: null,
  watch: { asked: false, said: [] },
  unread: false,
  used: 0,
  hangs: null,
  changed: 0,
  carried: null,
  ...set,
});

export function newWorkspace(thread: string, board: string, now: number): Workspace {
  const first = makeThread(thread, nextColor([]), [freeBoard(board)], { used: now });
  return { threads: [first], active: thread, closed: [], library: null, at: null, look: null, draft: '', known: [], visits: now };
}

/** Goes to a thread, out of the library. */
export function openThread(space: Workspace, id: string): Workspace {
  if (!threadOf(space, id)) return space;
  const threads = space.threads.map((thread) => (thread.id !== id ? paused(thread) : thread.unread ? { ...thread, unread: false } : thread));
  const same = space.active === id && space.library === null && space.look === null && threads.every((thread, index) => thread === space.threads[index]);
  return same ? space : { ...space, threads, active: id, library: null, at: null, look: null };
}

/** Adds a thread and goes to it. */
export const addThread = (space: Workspace, thread: Thread, now: number): Workspace =>
  touch(openThread({ ...space, threads: [...space.threads, thread] }, thread.id), thread.id, now);

/** A thread that nothing has happened in: the one there is already, or a new one. */
export function newThread(space: Workspace, ids: { readonly thread: string; readonly board: string }, now: number): Workspace {
  const free = space.threads.find(isUntouched);
  return free ? openThread(space, free.id) : addThread(space, makeThread(ids.thread, nextColor(space.threads), [freeBoard(ids.board)]), now);
}

/** Starts a thread with these boards, in the place of one that was never used. */
export function startThread(space: Workspace, id: string, place: Look, now: number, set: Partial<Thread> = {}): Workspace {
  const free = space.threads.find(isUntouched);
  const boards = place.boards.map((board) => (board.caption ? { ...board, caption: undefined } : board));
  if (!free) return addThread(space, makeThread(id, nextColor(space.threads), boards, { active: place.active, ...set }), now);
  const filled = changeThread(space, free.id, (thread) => ({ ...thread, ...set, boards, active: place.active }));
  return touch(openThread(filled, free.id), free.id, now);
}

/** Goes to the thread that has this already, or starts one with it. */
export function openSubject(space: Workspace, id: string, boards: readonly Board[], now: number): Workspace {
  const open = findSubject(space, boards[0]!.subject);
  if (!open) return startThread(space, id, { boards, active: boards[0]!.id }, now);
  return showBoard(openThread(space, open.thread.id), open.board.id);
}

const sameLine = (a: Line, b: Line): boolean => a.start === b.start && a.moves.length === b.moves.length && a.moves.every(({ uci }, index) => uci === b.moves[index]!.uci);

/**
 * Whether a page shows something of a thing that its board in a thread does not have: another line of a lesson, or moves
 * that have yet to arrive there. A line that is being played from memory is not given up for another.
 */
function showsMore({ subject: mine, line }: Board, { subject: theirs, line: shown }: Board): boolean {
  if (mine.kind === 'lesson' && theirs.kind === 'lesson') return mine.drill === null && theirs.branch !== null && theirs.branch !== mine.branch;
  if (mine.kind === 'game' && theirs.kind === 'game') return theirs.ready && !mine.ready;
  return mine.kind === 'ai' && shown.moves.length > line.moves.length;
}

/**
 * What the open page shows becomes a thread, because the player has begun something with it. A game or a set that has a
 * thread goes on there, at the move the page was showing.
 */
export function takeLook(space: Workspace, id: string, now: number): Workspace {
  if (!isLooking(space)) return space.library ? openThread(space, space.active) : space;
  const { look } = space;
  const seen = boardOf(look);
  const open = findSubject(space, seen.subject);
  if (!open) return { ...startThread(space, id, look, now), draft: '' };
  // Of the boards of a note it is the one that was on the page.
  const mine = open.thread.boards.find((one) => sameSubject(one.subject, seen.subject) && sameLine(one.line, seen.line)) ?? open.board;
  const there = showBoard(openThread({ ...space, draft: '' }, open.thread.id), mine.id);
  const layers = { trial: null, show: null, retry: seen.retry, from: seen.from };
  if (sameLine(mine.line, seen.line)) return changeBoard(there, mine.id, (board) => ({ ...board, ...layers, line: { ...board.line, cursor: seen.line.cursor } }));
  return showsMore(mine, seen) ? changeBoard(there, mine.id, (board) => ({ ...board, ...layers, subject: seen.subject, line: seen.line })) : there;
}

/** Deleting the thread on show goes to the one used last; deleting the only one leaves a fresh one. */
export function closeThread(space: Workspace, id: string, ids: { readonly thread: string; readonly board: string }, now: number): Workspace {
  const gone = threadOf(space, id);
  if (!gone) return space;
  const threads = space.threads.filter((thread) => thread !== gone);
  const left = { ...space, threads, closed: [paused(gone), ...space.closed].slice(0, KEPT_CLOSED) };
  if (threads.length === 0) return newThread({ ...left, active: '' }, ids, now);
  if (space.active !== id) return left;
  const last = threads.reduce((best, thread) => (thread.used > best.used ? thread : best));
  // Under a page of the library only what lies behind it changes.
  return space.library ? { ...left, active: last.id } : openThread(left, last.id);
}

/** What was going on in a thread when it was deleted went on without it, so its words are read again. */
function atRest(thread: Thread): Thread {
  const { chat, words } = thread;
  if (words === 'here' && chat.turn.status === 'idle') return thread;
  return { ...thread, chat: { ...chat, items: keptItems(chat), turn: IDLE_TURN }, words: 'kept', cut: pendingOf(chat)?.id ?? thread.cut };
}

/** Brings a deleted thread back, and goes to it unless it was deleted from somewhere else. */
export function reopenThread(space: Workspace, id: string, goes = true): Workspace {
  const back = space.closed.find((thread) => thread.id === id);
  if (!back) return space;
  const there = { ...space, threads: [...space.threads, atRest(back)], closed: space.closed.filter((thread) => thread !== back) };
  return goes ? openThread(there, id) : there;
}

const clean = (name: string): string | null => Array.from(plainName(name)).slice(0, LONGEST_NAME).join('').trim() || null;

export const renameThread = (space: Workspace, id: string, name: string): Workspace =>
  changeThread(space, id, (thread) => (thread.name === clean(name) ? thread : { ...thread, name: clean(name) }));

// ---------- the boards of a thread ----------

/** Goes to another board of the thread, or of the page. */
export function showBoard(space: Workspace, id: string): Workspace {
  const go = <Place extends Look>(place: Place): Place =>
    place.active === id || !place.boards.some((board) => board.id === id) ? place : { ...place, active: id, boards: place.boards.map((board) => (board.id === id ? board : pause(board))) };
  if (space.look?.boards.some((board) => board.id === id)) {
    const look = go(space.look);
    return look === space.look ? space : { ...space, look };
  }
  const home = homeOf(space, id);
  return home ? changeThread(space, home.id, go) : space;
}

/** Puts a board into a thread, in the place of one that was never used, and shows it there. */
export function addBoard(space: Workspace, thread: string, board: Board): Workspace {
  return changeThread(space, thread, (home) => {
    const free = home.boards.find((one) => one.id === home.active && isBlank(one) && one.name === null);
    if (!free) return { ...home, boards: [...home.boards.map(pause), board], active: board.id };
    const pair = home.pair && (home.pair.map((one) => (one === free.id ? board.id : one)) as unknown as Pair);
    return { ...home, boards: home.boards.map((one) => (one === free ? board : one)), active: board.id, pair };
  });
}

/**
 * Hangs a game beside the board `of` that it was played on, where something else takes its place. It comes before that one,
 * as it was played before. In a thread of puzzles it comes after all of them, because that is not about the game.
 */
export function hangApart(space: Workspace, of: string, game: Board): Workspace {
  const home = homeOf(space, of);
  if (!home) return space;
  const others = home.boards.filter((board) => board.id !== game.id);
  const at = others.findIndex((board) => board.id === of);
  const { subject } = others[at]!;
  const isOfPuzzles = subject.kind === 'puzzles' || (subject.kind === 'play' && subject.after !== null);
  const before = isOfPuzzles ? others.length : at;
  return changeThread(space, home.id, (thread) => ({ ...thread, boards: [...others.slice(0, before), game, ...others.slice(before)] }));
}

/** Goes to the board of the thread that has the same game, set or lesson, or adds this one. */
export function putBoard(space: Workspace, thread: string, board: Board): Workspace {
  const same = threadOf(space, thread)?.boards.find((one) => sameSubject(one.subject, board.subject));
  return same ? showBoard(space, same.id) : addBoard(space, thread, board);
}

/** The same for a board that took a while to come: it is only shown if `after` is still the board on show in its thread. */
export function putBoardAfter(space: Workspace, thread: string, after: string, board: Board): Workspace {
  const active = threadOf(space, thread)?.active;
  if (active === undefined || active === after) return putBoard(space, thread, board);
  return showBoard(putBoard(showBoard(space, after), thread, board), active);
}

/**
 * Lays a board of a thread beside the one that is on show. It is the one touched last then, so it is the one that is meant.
 * What plays on the other one is over with that. A hand lays it at the left or the right: where two lie there already it
 * takes the place of the one on that side, and it hangs on that side of the other from then on.
 */
export function layBeside(space: Workspace, id: string, side?: 'l' | 'r'): Workspace {
  const home = homeOf(space, id);
  if (!home) return space;
  const [left, right] = (side && pairOf(home)) ?? [home.active, home.active];
  const stays = side === 'l' ? right : left;
  if (stays === id) return space;
  const still = changeBoard(space, stays, (board) => (isShowing(board) ? rest(board) : board));
  const laid = changeThread(showBoard(still, id), home.id, (thread) => ({ ...thread, pair: [stays, id] }));
  const at = home.boards.filter((board) => board.id !== id).findIndex((board) => board.id === stays);
  const isLeft = home.boards.findIndex((board) => board.id === id) <= at;
  return !side || isLeft === (side === 'l') ? laid : moveBoard(laid, id, side === 'l' ? at : at + 1);
}

/** Puts one of the two back to the others, and the other one lies there alone. */
export function putBack(space: Workspace, id: string): Workspace {
  const home = homeOf(space, id);
  const stays = home && pairOf(home)?.find((one) => one !== id);
  return home && stays ? changeThread(showBoard(space, stays), home.id, (thread) => ({ ...thread, pair: null })) : space;
}

/** Hangs a board at another place among those of its thread, counted without itself. */
export function moveBoard(space: Workspace, id: string, to: number): Workspace {
  const home = homeOf(space, id);
  if (!home) return space;
  const others = home.boards.filter((board) => board.id !== id);
  const boards = [...others.slice(0, to), ...home.boards.filter((board) => board.id === id), ...others.slice(to)];
  return boards.every((board, index) => board === home.boards[index]) ? space : changeThread(space, home.id, (thread) => ({ ...thread, boards }));
}

/** `Thread.hangs` of one that a hand has taken off the edge. It is still among all the boards, and hangs there again when it is used. */
export const PUT_AWAY = 0;

export const hangAt = (space: Workspace, id: string, hangs: number | null): Workspace =>
  changeThread(space, id, (thread) => (thread.hangs === hangs ? thread : { ...thread, hangs }));

/** Hangs a thread between two others, by the numbers these hang by. Null is the end of the row. */
export function hangThread(space: Workspace, id: string, before: number | null, after: number | null): Workspace {
  if (before === null && after === null) return space;
  return hangAt(space, id, before === null ? after! + 1 : after === null ? before - 1 : (before + after) / 2);
}

/** Closing goes to the board beside it. The only board of a thread stays. */
export function closeBoard(space: Workspace, id: string): Workspace {
  const home = homeOf(space, id);
  if (!home || home.boards.length < 2) return space;
  const at = home.boards.findIndex((board) => board.id === id);
  const boards = home.boards.filter((board) => board.id !== id);
  const active = home.active === id ? (pairOf(home)?.find((one) => one !== id) ?? boards[Math.max(0, at - 1)]!.id) : home.active;
  return changeThread(space, home.id, (thread) => ({ ...thread, boards, active }));
}

export const renameBoard = (space: Workspace, id: string, name: string): Workspace =>
  changeBoard(space, id, (board) => (board.name === clean(name) ? board : { ...board, name: clean(name) }));

// ---------- the library ----------

/**
 * Opens a page of the library, or another thing on the open one. What the thread was playing waits. From one page to the
 * next the board stays as it is until there is something else to show, or that of the thread would be seen in between.
 */
export function openLibrary(space: Workspace, library: LibraryView, at: string | null = null): Workspace {
  if (space.library === library && space.at === at) return space;
  return { ...changeThread(space, space.active, paused), library, at };
}

export const closeLibrary = (space: Workspace): Workspace => (space.library ? openThread(space, space.active) : space);

/** What the open page shows on the board. */
export const lookAt = (space: Workspace, boards: readonly Board[], active = boards[0]?.id): Workspace =>
  space.library === null ? space : { ...space, look: active === undefined ? null : { of: space.library, boards, active } };

/** The open page has nothing of its own to show, so what the page before it had on the board goes. */
export const lookAway = (space: Workspace): Workspace => (space.look === null || space.look.of === space.library ? space : { ...space, look: null });
