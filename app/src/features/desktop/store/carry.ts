// The threads on more than one device. The browser has its own and never waits; the server keeps each as some device sent
// it, with a number that grows with every change of any of them. A thread remembers what the server had of it
// (`Thread.carried`), so that one that has gone on here and somewhere else is put together part by part (parts.ts): what
// only one device has changed is as it is there, and what both have changed is as on the one that a hand changed last.
// What is typed and not sent, and an answer that is on its way, are this browser's alone. Pure.
import type { KeptThread } from '@/api/types';
import { INITIAL_CHAT_STATE } from '@/features/chat/chatReducer';
import { count, fields, text } from '@/lib/check';

import { nextColor } from '../threads';
import { isLeading } from './layers';
import { hold } from './line';
import type { Board, Carried, Parts, Subject, Thread, Workspace } from './model';
import { isLeft, isTorn, joined, partsOf, sum, whoseOf, type Place, type Thing } from './parts';
import { FORMAT, keptThread, readThread } from './persist';
import { shortLine } from './stored';
import { closeThread, findSubject, isBlank, isUntouched, threadOf } from './threads';
import { withItems } from './words';

const THINGS: readonly Thing[] = ['name', 'color', 'active', 'pair', 'acted', 'unshared', 'asked', 'choices', 'watch', 'unread', 'used', 'hangs'];
const SENT: readonly string[] = [...THINGS, 'session', 'items'];
/** Before the server has a thread there is nothing that both have gone on from. */
const NOTHING: Parts = {};
/** The number of a thread that the server has with words that are gone here (`withoutItems`). It gives this one to none. */
const WITHOUT_WORDS = 0;

// ---------- what goes to the server ----------

/** An attempt at a puzzle goes to the server from the device it was made on. */
const withoutPending = (subject: Subject): Subject => (subject.kind === 'puzzles' && subject.resume?.pending ? { ...subject, resume: { ...subject.resume, pending: null } } : subject);

/** What is only half said here stays here. A thread can have hundreds of games that were played here, so they go as their moves alone. */
function toSend(thread: Thread) {
  const { draft: _, later: _later, error: _error, changed: _changed, carried: _carried, cut, ...kept } = keptThread(thread);
  return { ...kept, boards: kept.boards.map((board) => ({ ...board, subject: withoutPending(board.subject), line: board.subject.kind === 'play' ? shortLine(board.line) : board.line })), items: kept.items.filter((item) => item.id !== cut) };
}

/** A board that plays nothing by itself. The moves that lead up to a question of the coach have been played, so the question is on it. */
function still(board: Board): Board {
  const { trial } = board;
  return hold(trial && isLeading(trial) ? { ...board, trial: { ...trial, line: { ...trial.line, cursor: trial.lead } } } : board);
}

/** A thread as every device reads it, so that two that are the same are written the same. Nothing in it plays by itself. */
export function sentOf(thread: Thread): ReturnType<typeof toSend> {
  const sent = toSend(thread);
  const read = readThread(JSON.parse(JSON.stringify(sent)))?.thread;
  return read ? { ...toSend({ ...read, boards: read.boards.map(still) }), turns: sent.turns } : sent;
}

export const partsSent = (sent: ReturnType<typeof sentOf>): Parts => partsOf(sent, SENT);

/** When a hand last changed it. A thread from before this was counted has the time it was last used. */
export const changedAt = (thread: Thread): number => thread.changed || thread.used;

/** Whether it has changed since the server had it. */
export const isAhead = (thread: Thread): boolean => thread.carried?.changed !== thread.changed;

/** Whether there is nothing in it but what is being typed, which stays in this browser. */
const isEmpty = (thread: Thread): boolean => isUntouched({ ...thread, draft: '' });

/** Whether something in it is in this browser alone, besides what is being typed. */
export const isOnlyHere = (thread: Thread): boolean => isAhead(thread) && (thread.carried !== null || !isEmpty(thread));

/** Whether there is something in it for another device. An answer that is being written goes when it is whole. */
export const isToSend = (thread: Thread): boolean => isOnlyHere(thread) && thread.chat.turn.status === 'idle';

/** Whether the coach is playing out a line in it. That is over in a moment, and then the board is as it was. */
export const isShowing = (thread: Thread): boolean => thread.boards.some((board) => board.show?.playing === true);

/** What the server has of a thread is this now, also for one that was deleted here in the meantime and can come back. */
function nowThere(space: Workspace, id: string, carried: Carried): Workspace {
  const told = (thread: Thread) => (thread.id === id && (thread.carried?.rev ?? 0) <= carried.rev ? { ...thread, carried } : thread);
  const [threads, closed] = [space.threads.map(told), space.closed.map(told)];
  return [...threads, ...closed].every((thread, at) => thread === [...space.threads, ...space.closed][at]) ? space : { ...space, threads, closed };
}

/** The server has the thread as it was at `changed`. */
export const isKeptThere = (space: Workspace, id: string, rev: number, changed: number, parts: Parts): Workspace => nowThere(space, id, { rev, changed, parts });

/** The server has deleted the thread, and has a number for that. Undo goes on from there. */
export const isDeletedThere = (space: Workspace, id: string, rev: number): Workspace => nowThere(space, id, { rev, changed: -1, parts: NOTHING });

/** Every thread that a rule of the workspace has changed, with the time of the hand that did it, or one step further when none did. */
export function stamped(before: Workspace, after: Workspace, hand: number): Workspace {
  if (after.threads === before.threads) return after;
  const threads = after.threads.map((thread, at) => {
    if (before.threads[at] === thread || before.threads.includes(thread)) return thread;
    return { ...thread, changed: Math.max(changedAt(thread) + 1, hand) };
  });
  return { ...after, threads };
}

/**
 * The threads that a rule has deleted, and those that it has brought back, by their ids. One that nobody has heard to
 * be on the server can be there all the same, when the page was left before the server's answer.
 */
export function goneIn(before: Workspace, after: Workspace): { readonly gone: readonly string[]; readonly back: readonly string[] } {
  if (after.threads.length === before.threads.length && after.threads.every((thread, at) => thread.id === before.threads[at]!.id)) return { gone: [], back: [] };
  const without = (one: Workspace, other: Workspace) => one.threads.filter((thread) => threadOf(other, thread.id) === null);
  return { gone: without(before, after).flatMap((thread) => (thread.carried || !isEmpty(thread) ? [thread.id] : [])), back: without(after, before).map((thread) => thread.id) };
}

// ---------- what comes from it ----------

/** What was said here and there. The words that the server has are read again when the conversation has gone on. */
function talkOf(mine: Thread, theirs: Thread, turns: number | null, was: Parts, here: Parts, there: Parts, whose: (part: string) => Place): Pick<Thread, 'chat' | 'words' | 'cut'> {
  const own = keptThread(mine);
  const session = (whose('session') === 'mine' ? mine : theirs).chat.sessionId;
  const torn = isTorn(was, here, there, 'items');
  const others = !torn && whose('items') === 'theirs';
  const further = turns === null ? theirs.used > mine.used : own.turns !== null && turns > own.turns;
  if (session === own.session && !torn && !others && !further) return { chat: mine.chat, words: mine.words, cut: mine.cut };
  const items = others ? [...theirs.chat.items, ...own.items.filter((item) => item.id === own.cut)] : torn ? withItems(own.items, theirs.chat.items) : own.items;
  return { chat: { ...INITIAL_CHAT_STATE, sessionId: session, items, error: own.error }, words: session === null && own.cut === null ? 'here' : 'kept', cut: own.cut };
}

/** What a browser puts under a thread that it sends, by its own clock: its answer can be lost, and what it sent comes back as if it were another's. */
export interface Signed {
  readonly by: string;
  readonly changed: number;
}

function readSigned(value: unknown): Signed | null {
  const { by, changed } = fields(value);
  return text(by) && count(changed) > 0 ? { by: by as string, changed: count(changed) } : null;
}

/**
 * A thread of this browser with what another device has made of it. `at` is when a hand there last changed it, by the
 * clock here. When it is `own`, this browser sent it and has gone on from there, unless words had to go from it since.
 */
function bothOf(mine: Thread, theirs: Thread, turns: number | null, rev: number, at: number, own: boolean): Thread {
  const [here, there] = [partsSent(sentOf(mine)), partsSent(sentOf(theirs))];
  const goesOn = own && changedAt(mine) >= at && mine.carried?.rev !== WITHOUT_WORDS;
  const was = goesOn ? there : isAhead(mine) ? (mine.carried?.parts ?? NOTHING) : here;
  const whose = whoseOf(was, here, there, changedAt(mine) > at ? 'mine' : 'theirs');
  const both = joined(mine, theirs, THINGS, whose);
  // Two devices that both began with an empty board in the same conversation have one of them too many.
  const begun = mine.carried ? both.boards : both.boards.filter((board) => !isBlank(board) || board.id === both.active);
  const used = Math.max(mine.used, theirs.used);
  const left = isLeft(here, there, whose) || isTorn(was, here, there, 'items') || used !== theirs.used || begun.length !== both.boards.length;
  return {
    ...both,
    ...talkOf(mine, theirs, turns, was, here, there, whose),
    boards: begun,
    draft: mine.draft,
    later: mine.later,
    used,
    changed: left ? Math.max(changedAt(mine), at) + 1 : at,
    carried: { rev, changed: at, parts: there },
  };
}

/** With one more thread. An empty one that has its colour takes another, so that the two can be told apart. */
function withThread(threads: readonly Thread[], more: Thread): readonly Thread[] {
  const free = threads.find((thread) => thread.color === more.color && !thread.carried && isUntouched(thread));
  return [...threads.map((thread) => (thread === free ? { ...thread, color: nextColor([...threads.filter((one) => one !== free), more]) } : thread)), more];
}

/** Whether a word of the server says anything new about a thread here. */
export const isNews = (space: Workspace, { id, rev }: KeptThread): boolean => rev > (threadOf(space, id)?.carried?.rev ?? 0);

/** Whether a newer version of the app has written it, with something that this page may not know. */
export const isFromNewer = ({ thread }: KeptThread): boolean => count(thread?.version) > FORMAT;

/**
 * The workspace with what the server says of one thread. A thread that cannot be read is left out, and stays as it is
 * here. `fresh` names what stands in the place of the last thread when that goes, and `me` is how this browser signs.
 */
export function bringIn(space: Workspace, told: KeptThread, now: number, fresh: { readonly thread: string; readonly board: string }, me: string | null = null): Workspace {
  if (!isNews(space, told)) return space;
  const mine = threadOf(space, told.id);
  if (told.thread === null) {
    if (!mine) return space;
    // One that was made here with the name of one that is gone is another thread.
    const after = isDeletedThere(space, told.id, told.rev);
    return mine.carried ? closeThread(after, told.id, fresh, now) : after;
  }
  const read = isFromNewer(told) ? null : readThread({ ...told.thread, id: told.id });
  if (!read) return space;
  const signed = readSigned(told.thread.signed);
  const own = signed !== null && signed.by === me;
  const at = own ? signed.changed : Math.max(1, now - told.age);
  const theirs: Thread = { ...read.thread, boards: read.thread.boards.map(still) };
  const next = mine ? bothOf(mine, theirs, read.turns, told.rev, at, own) :{ ...theirs, changed: at, carried: { rev: told.rev, changed: at, parts: partsSent(sentOf(theirs)) } };
  return {
    ...space,
    threads: mine ? space.threads.map((thread) => (thread === mine ? next : thread)) : withThread(space.threads, next),
    closed: space.closed.filter((thread) => thread.id !== told.id),
    visits: Math.max(space.visits, next.used),
  };
}

/** The server has lost its threads, so it gets every one of them again. */
export const asNew = (space: Workspace): Workspace => ({ ...space, threads: space.threads.map((thread) => (thread.carried ? { ...thread, carried: null } : thread)) });

/** A thread whose words had to go from this browser. The server has them, and says so before it takes the thread again. */
export const withoutItems = (carried: Carried | null): Carried | null => carried && { ...carried, rev: WITHOUT_WORDS, parts: { ...carried.parts, items: sum([]) } };

// ---------- one conversation, two threads ----------

/** `stays` with the boards of `goes` that it does not have. */
function folded(stays: Thread, goes: Thread): Thread {
  const { boards } = goes;
  const has = (board: Board) => isBlank(board) || findSubject({ threads: [stays] }, board.subject) !== null;
  const own = keptThread(stays);
  const said = keptThread(goes).items.filter((item) => item.id !== keptThread(goes).cut);
  const talk: Partial<Thread> = said.length > 0 ? { chat: { ...INITIAL_CHAT_STATE, sessionId: own.session, items: withItems(own.items, said), error: own.error }, words: 'kept', cut: own.cut } : {};
  return {
    ...stays,
    ...talk,
    name: stays.name ?? goes.name,
    boards: [...stays.boards, ...boards.filter((board) => !has(board))],
    draft: stays.draft || goes.draft,
    used: Math.max(stays.used, goes.used),
    changed: Math.max(changedAt(stays), changedAt(goes)) + 1,
  };
}

/**
 * Two devices can each have made a thread for one conversation. Both keep the same one of the two: one that the server
 * has, and of those the one whose name comes first. `gone` are the others that the server has too.
 */
export function withoutTwins(space: Workspace, isBusy: (thread: Thread) => boolean): { readonly space: Workspace; readonly gone: readonly string[] } {
  let next = space;
  const gone: string[] = [];
  for (const session of new Set(space.threads.map((thread) => thread.chat.sessionId))) {
    const twins = session === null ? [] : space.threads.filter((thread) => thread.chat.sessionId === session);
    if (twins.length < 2 || twins.some(isBusy)) continue;
    const there = twins.filter((thread) => thread.carried);
    const stays = (there.length > 0 ? there : twins).reduce((first, thread) => (thread.id < first.id ? thread : first));
    const others = twins.filter((thread) => thread !== stays);
    const whole = others.reduce(folded, stays);
    gone.push(...others.flatMap((thread) => (thread.carried ? [thread.id] : [])));
    next = {
      ...next,
      active: others.some((thread) => thread.id === next.active) ? stays.id : next.active,
      threads: next.threads.flatMap((thread) => (thread === stays ? [whole] : others.includes(thread) ? [] : [thread])),
    };
  }
  return { space: next, gone };
}
