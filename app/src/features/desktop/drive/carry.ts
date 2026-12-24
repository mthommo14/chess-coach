// The threads follow the player to another device. What changes here goes to the server a moment after it rests, and what
// another device has changed comes in when the page opens, comes back into sight or is online again. Nothing here waits
// for any of that, and a thread that somebody is in the middle of takes the newer state when the hands rest. What goes
// where, and who counts when two have changed the same, is in store/carry.ts.
import { api, ApiError } from '@/api/client';
import { chosenPlayer, NOBODY } from '@/api/player';
import type { KeptThread } from '@/api/types';
import { localId } from '@/lib/ids';

import { restoreWords } from '../coach/turns';
import { asNew, bringIn, changedAt, isAhead, isDeletedThere, isFromNewer, isKeptThere, isNews, isOnlyHere, isShowing,isToSend, partsSent, sentOf, withoutTwins, type Signed } from '../store/carry';
import { goingOf } from '../store/going';
import { atRest } from '../store/hands';
import type { Board, Parts, Thread, Workspace } from '../store/model';
import { cut, titleOf } from '../store/names';
import { reopenThread, threadOf } from '../store/threads';
import { newId, workspace } from '../store/workspace';
import { showToast } from '../toast';

/** A change goes up when nothing has changed for so long, and after the longer time in any case. */
const REST_MS = 2000;
const LONGEST_MS = 15_000;
/** How often to look whether the hands have come to rest. */
const LOOK_MS = 500;
/** What did not go up or come in is tried again after this, if nothing else asks for it before. */
const RETRY_MS = 60_000;
/** What a browser still sends once its page is being left, in bytes: 64 KiB for all of it together. */
const LAST_WORDS = 60_000;
/** Another device can change a thread again while two states of it are put together. */
const TRIES = 4;
/** Higher than any number the server gives out, to hear nothing but the newest one. */
const NEWEST = 2 ** 31 - 1;

/** Whose threads all of this is about. */
let player: string | null | undefined;
/** The number of the newest change that this window has taken in. The one that is written down is for the next page. */
let since: number | null = 0;
/** The lowest number of a thread that a newer version of the app has written, which this page leaves to the next one. */
let unread = Number.POSITIVE_INFINITY;
/** Threads whose newer state waits for the hands to rest, with the time a hand elsewhere made it. */
const held = new Map<string, number>();
/** Threads that the server does not take, by the change it did not take: too large, or too many. */
const refused = new Map<string, number>();
/** Threads that are on their way, by the change that is. */
const going = new Map<string, number>();
let pulling: Promise<void> | null = null;
let sending: Promise<void> | null = null;
let looking: ReturnType<typeof setTimeout> | undefined;
let retrying: ReturnType<typeof setTimeout> | undefined;
let resting: ReturnType<typeof setTimeout> | undefined;
/** Since when something waits to go up. */
let waiting: number | null = null;

/** A first visit has a player only at its end, and another one can be chosen in an open page. */
function isSomebody(): boolean {
  const now = chosenPlayer();
  if (now !== player) {
    player = now;
    since = workspace.heard().rev;
    unread = Number.POSITIVE_INFINITY;
    held.clear();
    refused.clear();
  }
  return now !== NOBODY;
}

// ---------- hands off ----------

const isTimed = ({ subject }: Board): boolean => subject.kind === 'play' && (subject.clock?.since ?? null) !== null;

/**
 * Whether somebody is in the middle of it: a hand on the board, a clock that runs, an answer that is being written or
 * read, or something that plays. Who has had a hand on it elsewhere since, at `elsewhere`, is not here to watch that play.
 */
function isInUse(thread: Thread, elsewhere = 0): boolean {
  if (thread.chat.turn.status !== 'idle' || thread.words === 'reading') return true;
  const { active, library } = workspace.get();
  if (thread.id !== active || library !== null || document.visibilityState === 'hidden') return false;
  const board = workspace.onShow();
  return !atRest() || isTimed(board) || (goingOf(board, 'normal') !== null && changedAt(thread) >= elsewhere);
}

const isHeld = (id: string): boolean => {
  const thread = held.has(id) ? workspace.thread(id) : null;
  return thread !== null && isInUse(thread, held.get(id));
};

/** Takes in what waited, as soon as nobody is in the middle of it any more. */
function lookAgain() {
  clearTimeout(looking);
  looking = setTimeout(() => ([...held.keys()].some(isHeld) ? lookAgain() : void comeIn()), LOOK_MS);
}

// ---------- what comes in ----------

/**
 * Everything up to this change is here. The next page goes on from it, once the threads themselves are written down, but
 * from no further than what this one could not read: it can be of a newer version of the app.
 */
function isHere(rev: number) {
  since = rev;
  const upTo = Math.min(rev, unread - 1);
  if (workspace.keepNow()) workspace.hear((was) => (was.rev !== null && was.rev >= upTo ? was : { ...was, rev: upTo }));
}

/** What was going on in it when it was deleted elsewhere is brought back here, with its words. */
function bringBack({ id, chat }: Thread) {
  if (chat.sessionId) restoreWords(id, chat.sessionId);
  workspace.update((space) => reopenThread(space, id));
}

/** Takes in what the server says. Gives the first thread that has to wait for the hands. */
function take(told: readonly KeptThread[]): KeptThread | undefined {
  const before = workspace.get();
  const { gone, me } = workspace.heard();
  const handAt = ({ age }: KeptThread) => Date.now() - age;
  const waits = told.filter((one) => {
    const mine = threadOf(before, one.id);
    return mine !== null && isNews(before, one) && isInUse(mine, handAt(one));
  });
  unread = Math.min(unread, ...told.filter(isFromNewer).map(({ rev }) => rev));
  for (const { id } of told) held.delete(id);
  for (const one of waits) held.set(one.id, handAt(one));
  let twins: readonly string[] = [];
  workspace.bring((space) => {
    const now = told.filter((one) => !waits.includes(one) && !gone.includes(one.id));
    const next = now.reduce<Workspace>((so, one) => bringIn(so, one, Date.now(), { thread: localId('t'), board: newId() }, me), space);
    if (next === space) return space;
    const one = withoutTwins(next, (thread) => isInUse(thread));
    twins = one.gone;
    return one.space;
  });
  if (twins.length > 0) workspace.hear((was) => ({ ...was, gone: [...was.gone, ...twins] }));
  const { closed } = workspace.get();
  // One that is only in the list goes without a word, as it would in another window.
  const missed = before.threads.find((thread) => (thread.id === before.active || isAhead(thread)) && workspace.thread(thread.id) === null && closed.some((one) => one.id === thread.id));
  if (missed) showToast(`You deleted "${cut(titleOf(missed))}" on another device.`, { action: { label: 'Undo', run: () => bringBack(missed) } });
  if (waits.length > 0) lookAgain();
  return waits[0];
}

/** The server has lost its threads and counts from the beginning again. It gets all of them, and is asked for all it has. */
function beginAgain() {
  since = 0;
  workspace.bring(asNew);
  workspace.hear((was) => ({ ...was, rev: 0 }));
}

async function pull() {
  const who = player;
  for (;;) {
    const from = since;
    const { threads, rev, more } = await api.threads(from ?? NEWEST);
    if (chosenPlayer() !== who) return;
    // What was sent meanwhile has shown that it counts from the beginning again.
    if (since !== null && from !== null && since < from) continue;
    if (from !== null && rev < from) {
      beginAgain();
      continue;
    }
    const waits = from === null ? undefined : take(threads);
    isHere(waits ? waits.rev - 1 : from !== null && more ? threads.at(-1)!.rev : rev);
    if (waits || !more) return;
  }
}

/** Asks for what other devices have changed. It is over when that is here, or when it cannot be had now. */
export function comeIn(): Promise<void> {
  // Whoever comes back to a page that is out of sight asks again.
  if (!isSomebody() || document.visibilityState === 'hidden') return Promise.resolve();
  const who = player;
  pulling ??= pull()
    .catch(tryAgain)
    .finally(() => {
      pulling = null;
      goUpSoon();
      // It was about whoever was here before.
      if (chosenPlayer() !== who) void comeIn();
    });
  return pulling;
}

/** The server's being away is heard of elsewhere (`onServerBack`), and so is a session that has ended. */
function tryAgain(error: unknown) {
  if (error instanceof ApiError && error.code === 'unauthorized') return;
  clearTimeout(retrying);
  retrying = setTimeout(() => void comeIn(), RETRY_MS);
}

// ---------- what goes up ----------

const isSame = (one: Parts, other: Parts): boolean => JSON.stringify(one) === JSON.stringify(other);
/** Whether it has to go up now. While the coach plays out a line it waits for the end of that, except when the page is left. */
const isDue = (thread: Thread, last: boolean): boolean => isToSend(thread) && (last || !isShowing(thread)) && refused.get(thread.id) !== thread.changed && !isHeld(thread.id);

/** How this browser signs what it sends. It is a name for nobody but the browser itself. */
function myName(): string {
  const { me } = workspace.heard();
  if (me) return me;
  const by = localId('w');
  workspace.hear((was) => ({ ...was, me: by }));
  return by;
}

/** Sends a thread as it is now, put together with what another device has made of it when there is such a thing. */
async function send(id: string, last = false) {
  const who = player;
  for (let tries = 0; tries < TRIES; tries += 1) {
    const thread = workspace.thread(id);
    if (!thread || !isDue(thread, last) || going.get(id) === thread.changed) return;
    const { changed, carried } = thread;
    const sent = sentOf(thread);
    const parts = partsSent(sent);
    // Only something of this browser's own has changed, such as what is being typed.
    if (carried && isSame(carried.parts, parts)) return workspace.bring((space) => isKeptThere(space, id, carried.rev, changed, parts));
    going.set(id, changed);
    try {
      const signed: Signed = { by: myName(), changed: changedAt(thread) };
      const { rev, theirs } = await api.keepThread(id, { rev: carried?.rev ?? 0, age: Math.max(0, Date.now() - signed.changed), thread: { ...sent, signed } }, last);
      if (chosenPlayer() !== who) return;
      if (rev <= (carried?.rev ?? 0)) {
        // It never gives a number twice. Another device has filled it again, so that its numbers are as high as before.
        beginAgain();
        void comeIn();
        continue;
      }
      if (theirs === null) {
        workspace.bring((space) => isKeptThere(space, id, rev, changed, parts));
        if (since === rev - 1) isHere(rev);
        if (workspace.thread(id)) return;
        // It was deleted here while it was on its way.
        workspace.hear((was) => (was.gone.includes(id) ? was : { ...was, gone: [...was.gone, id] }));
        return goUpSoon();
      }
      if (take([theirs])) return;
      // What cannot be read here is not written over either.
      if (workspace.thread(id)?.carried?.rev !== theirs.rev) refused.set(id, changed);
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'bad_request')) throw error;
      refused.set(id, changed);
      return;
    } finally {
      if (going.get(id) === changed) going.delete(id);
    }
  }
}

/** Tells the server what was deleted here. One that it never had is gone there too. */
async function drop(id: string, last = false) {
  const who = player;
  const rev = await api.dropThread(id, last).then(
    (answer) => answer.rev,
    (error: unknown) => {
      if (error instanceof ApiError && error.code === 'not_found') return null;
      throw error;
    },
  );
  if (chosenPlayer() !== who) return;
  workspace.hear((was) => ({ ...was, gone: was.gone.filter((one) => one !== id) }));
  if (rev !== null) workspace.bring((space) => isDeletedThere(space, id, rev));
}

/** One that the server trips over does not hold up the others. It fails afterwards, with the first trouble there was. */
async function sendAll() {
  let trouble: unknown = null;
  const all = [...workspace.heard().gone.map((id) => () => drop(id)), ...workspace.get().threads.map(({ id }) => () => send(id))];
  for (const one of all) {
    await one().catch((error: unknown) => {
      // Away, or closed to everything that is asked.
      if (!(error instanceof ApiError) || error.status === null || error.code === 'unauthorized') throw error;
      trouble ??= error;
    });
  }
  if (trouble !== null) throw trouble;
}

/**
 * Before this browser forgets everything: what has changed here goes up, and it is over when the server has it. Fails
 * when that cannot be now. Gives the names of the threads that did not go: the server does not take them, or the coach
 * is still at work in them.
 */
export async function allGoUp(): Promise<readonly string[]> {
  if (!isSomebody()) return [];
  await sending;
  await sendAll();
  return workspace.get().threads.filter(isOnlyHere).map((thread) => cut(titleOf(thread)));
}

function goUp() {
  clearTimeout(resting);
  if (!isSomebody()) return;
  if (sending) return goUpSoon();
  waiting = null;
  sending = sendAll()
    .catch(tryAgain)
    .finally(() => {
      sending = null;
    });
}

/** A moment after the last change, so that a game that is played goes up between two moves and not with each of them. */
function goUpSoon() {
  const now = Date.now();
  waiting ??= now;
  clearTimeout(resting);
  resting = setTimeout(goUp, Math.max(0, Math.min(REST_MS, waiting + LONGEST_MS - now)));
}

/** The page is being left, or put away on a phone that may not come back to it. What has not gone up goes now. */
function goUpNow() {
  if (!isSomebody()) return;
  let room = LAST_WORDS;
  for (const id of workspace.heard().gone) drop(id, true).catch(() => undefined);
  for (const thread of workspace.get().threads.filter((one) => isDue(one, true))) {
    room -= new TextEncoder().encode(JSON.stringify(sentOf(thread))).length;
    send(thread.id, room > 0).catch(() => undefined);
  }
}

/** Begins to send what changes here. Gives what ends it. */
export function carryOn(): () => void {
  let before = workspace.get().threads;
  const leave = workspace.subscribe(() => {
    if (chosenPlayer() !== player) return void comeIn();
    const { threads } = workspace.get();
    if (threads !== before && (threads.length !== before.length || threads.some((thread) => isDue(thread, false)))) goUpSoon();
    before = threads;
  });
  const hidden = () => {
    if (document.visibilityState === 'hidden') goUpNow();
  };
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('pagehide', goUpNow);
  goUpSoon();
  return () => {
    leave();
    document.removeEventListener('visibilitychange', hidden);
    window.removeEventListener('pagehide', goUpNow);
    for (const timer of [looking, retrying, resting]) clearTimeout(timer);
  };
}
