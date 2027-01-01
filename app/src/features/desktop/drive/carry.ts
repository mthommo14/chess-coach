// The threads follow the player to another device. What changes here goes to the server a moment after it rests, and what
// another device has changed comes in when the page opens, comes back into sight or is online again. Nothing here waits
// for any of that, and a thread that somebody is in the middle of takes the newer state when the hands rest. What goes
// where, and who counts when two have changed the same, is in store/carry.ts.
import { api, ApiError } from '@/api/client';
import { chosenPlayer, NOBODY } from '@/api/player';
import type { KeptThread } from '@/api/types';
import { hadRoom, isFull, sayFull } from '@/features/puzzle/attemptQueue';
import { localId } from '@/lib/ids';

import { restoreWords } from '../coach/turns';
import { asNew, bringIn, changedAt, isAhead, isDeletedThere, isFromNewer, isKeptThere, isNews, isOnlyHere, isShowing,isToSend, partsSent, sentOf, withoutTwins, type Signed } from '../store/carry';
import { goingOf } from '../store/going';
import { atRest } from '../store/hands';
import type { Board, Parts, Thread, Workspace } from '../store/model';
import { cut, titleOf } from '../store/names';
import { reopenThread, threadOf } from '../store/threads';
import { newId, shelfOf, workspace, type Shelf } from '../store/workspace';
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

/** Somebody's threads on their way between this browser and the server, and how far that is. */
interface Load {
  /** Whose they are. Every request says it. */
  readonly player: string | null;
  /** Where this browser has them: open on the page, or only written down. */
  readonly shelf: Shelf;
  /** The number of the newest change that this window has taken in. The one that is written down is for the next page. */
  since: number | null;
  /** The lowest number of a thread that a newer version of the app has written, which this page leaves to the next one. */
  unread: number;
  /** Threads whose newer state waits for the hands to rest, with the time a hand elsewhere made it. */
  readonly held: Map<string, number>;
  /** Threads that the server does not take, by the change it did not take: too large, or too many. */
  readonly refused: Map<string, number>;
  /** Threads that the server had no room for, by the size they had then. */
  readonly cramped: Map<string, number>;
  /** Threads that are on their way, by the change that is. */
  readonly going: Map<string, number>;
}

const loadOf = (player: string | null, shelf: Shelf): Load => ({ player, shelf, since: shelf.heard().rev, unread: Number.POSITIVE_INFINITY, held: new Map(), refused: new Map(), cramped: new Map(), going: new Map() });

/** Of whoever the page is about. */
let open: Load | null = null;
let pulling: Promise<void> | null = null;
let sending: Promise<void> | null = null;
let looking: ReturnType<typeof setTimeout> | undefined;
let retrying: ReturnType<typeof setTimeout> | undefined;
let resting: ReturnType<typeof setTimeout> | undefined;
/** Since when something waits to go up. */
let waiting: number | null = null;

/** Another player can be chosen in an open page. */
function onPage(): Load {
  const now = chosenPlayer();
  if (open?.player !== now) open = loadOf(now, workspace);
  return open;
}

/** A first visit has a player only at its end. */
const isSomebody = (): boolean => onPage().player !== NOBODY;
const isOpen = ({ shelf }: Load): boolean => shelf === workspace;
/** The page is about somebody else by now. */
const isPast = (load: Load): boolean => isOpen(load) && chosenPlayer() !== load.player;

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

const isHeld = ({ held, shelf }: Load, id: string): boolean => {
  const thread = held.has(id) ? shelf.thread(id) : null;
  return thread !== null && isInUse(thread, held.get(id));
};

/** Takes in what waited, as soon as nobody is in the middle of it any more. */
function lookAgain() {
  clearTimeout(looking);
  looking = setTimeout(() => {
    const load = onPage();
    if ([...load.held.keys()].some((id) => isHeld(load, id))) lookAgain();
    else void comeIn();
  }, LOOK_MS);
}

// ---------- what comes in ----------

/**
 * Everything up to this change is here. The next page goes on from it, once the threads themselves are written down, but
 * from no further than what this one could not read: it can be of a newer version of the app.
 */
function isHere(load: Load, rev: number) {
  load.since = rev;
  const upTo = Math.min(rev, load.unread - 1);
  if (load.shelf.keepNow()) load.shelf.hear((was) => (was.rev !== null && was.rev >= upTo ? was : { ...was, rev: upTo }));
}

/** What was going on in it when it was deleted elsewhere is brought back here, with its words. */
function bringBack({ id, chat }: Thread) {
  if (chat.sessionId) restoreWords(id, chat.sessionId);
  workspace.update((space) => reopenThread(space, id));
}

/** Takes in what the server says. Gives the first thread that has to wait for the hands. */
function take(load: Load, told: readonly KeptThread[]): KeptThread | undefined {
  const { shelf, held } = load;
  const before = shelf.get();
  const { gone, me } = shelf.heard();
  const handAt = ({ age }: KeptThread) => Date.now() - age;
  const waits = told.filter((one) => {
    const mine = threadOf(before, one.id);
    return mine !== null && isOpen(load) && isNews(before, one) && isInUse(mine, handAt(one));
  });
  load.unread = Math.min(load.unread, ...told.filter(isFromNewer).map(({ rev }) => rev));
  for (const { id } of told) held.delete(id);
  for (const one of waits) held.set(one.id, handAt(one));
  let twins: readonly string[] = [];
  shelf.bring((space) => {
    const now = told.filter((one) => !waits.includes(one) && !gone.includes(one.id));
    const next = now.reduce<Workspace>((so, one) => bringIn(so, one, Date.now(), { thread: localId('t'), board: newId() }, me), space);
    if (next === space) return space;
    const one = withoutTwins(next, (thread) => isOpen(load) && isInUse(thread));
    twins = one.gone;
    return one.space;
  });
  if (twins.length > 0) shelf.hear((was) => ({ ...was, gone: [...was.gone, ...twins] }));
  if (!isOpen(load)) return undefined;
  const { closed } = workspace.get();
  // One that is only in the list goes without a word, as it would in another window.
  const missed = before.threads.find((thread) => (thread.id === before.active || isAhead(thread)) && workspace.thread(thread.id) === null && closed.some((one) => one.id === thread.id));
  if (missed) showToast(`You deleted "${cut(titleOf(missed))}" on another device.`, { action: { label: 'Undo', run: () => bringBack(missed) } });
  if (waits.length > 0) lookAgain();
  return waits[0];
}

/** The server has lost its threads and counts from the beginning again. It gets all of them, and is asked for all it has. */
function beginAgain(load: Load) {
  load.since = 0;
  load.shelf.bring(asNew);
  load.shelf.hear((was) => ({ ...was, rev: 0 }));
}

async function pull(load: Load) {
  for (;;) {
    const from = load.since;
    const { threads, rev, more } = await api.threads(from ?? NEWEST);
    if (isPast(load)) return;
    // What was sent meanwhile has shown that it counts from the beginning again.
    if (load.since !== null && from !== null && load.since < from) continue;
    if (from !== null && rev < from) {
      beginAgain(load);
      continue;
    }
    const waits = from === null ? undefined : take(load, threads);
    isHere(load, waits ? waits.rev - 1 : from !== null && more ? threads.at(-1)!.rev : rev);
    if (waits || !more) return;
  }
}

/** Asks for what other devices have changed. It is over when that is here, or when it cannot be had now. */
export function comeIn(): Promise<void> {
  // Whoever comes back to a page that is out of sight asks again.
  if (!isSomebody() || document.visibilityState === 'hidden') return Promise.resolve();
  const load = onPage();
  pulling ??= pull(load)
    .catch(tryAgain)
    .finally(() => {
      pulling = null;
      goUpSoon();
      // It was about whoever was here before.
      if (isPast(load)) void comeIn();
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
/** In bytes. */
const sizeOf = (sent: ReturnType<typeof sentOf>): number => new TextEncoder().encode(JSON.stringify(sent)).length;
/** Whether it has to go up now. While the coach plays out a line it waits for the end of that, except when the page is left. */
const isDue = (load: Load, thread: Thread, last: boolean): boolean => isToSend(thread) && (last || !isShowing(thread)) && load.refused.get(thread.id) !== thread.changed && !isHeld(load, thread.id);

/** How this browser signs what it sends. It is a name for nobody but the browser itself. */
function myName({ shelf }: Load): string {
  const { me } = shelf.heard();
  if (me) return me;
  const by = localId('w');
  shelf.hear((was) => ({ ...was, me: by }));
  return by;
}

/**
 * A thread that is too long for the server stays in this browser, and the player hears that once, also when the page is
 * opened again. False when nobody is there to hear it.
 */
function sayTooLong({ shelf }: Load, thread: Thread): boolean {
  if (shelf.heard().long.includes(thread.id)) return true;
  if (document.visibilityState === 'hidden') return false;
  shelf.hear((was) => ({ ...was, long: [...was.long.filter((id) => shelf.thread(id)), thread.id] }));
  showToast(`"${cut(titleOf(thread))}" has grown too long to go to your other devices. What is new in it stays in this browser. Begin a new thread to have it everywhere.`, {
    short: 'Too long to save. Begin a new thread.',
    tone: 'error',
  });
  return true;
}

/**
 * The server has kept a thread of this size. That says that it has room only when it did not have the thread before, or
 * refused it when it was no longer than now: one that gets shorter is kept without room as well.
 */
function isKept({ cramped }: Load, { id, carried }: Thread, size: number) {
  if (size >= (carried?.rev ? (cramped.get(id) ?? Number.POSITIVE_INFINITY) : 0)) hadRoom();
  cramped.delete(id);
}

/** Sends a thread as it is now, put together with what another device has made of it when there is such a thing. */
async function send(load: Load, id: string, last = false) {
  const { player, shelf, refused, cramped, going } = load;
  for (let tries = 0; tries < TRIES; tries += 1) {
    const thread = isPast(load) ? null : shelf.thread(id);
    if (!thread || !isDue(load, thread, last) || going.get(id) === thread.changed) return;
    const { changed, carried } = thread;
    const sent = sentOf(thread);
    const parts = partsSent(sent);
    // Only something of this browser's own has changed, such as what is being typed.
    if (carried && isSame(carried.parts, parts)) return shelf.bring((space) => isKeptThere(space, id, carried.rev, changed, parts));
    going.set(id, changed);
    try {
      const signed: Signed = { by: myName(load), changed: changedAt(thread) };
      const { rev, theirs } = await api.keepThread(id, { rev: carried?.rev ?? 0, age: Math.max(0, Date.now() - signed.changed), thread: { ...sent, signed } }, last, player);
      if (isPast(load)) return;
      if (rev <= (carried?.rev ?? 0)) {
        // It never gives a number twice. Another device has filled it again, so that its numbers are as high as before.
        beginAgain(load);
        if (isOpen(load)) void comeIn();
        continue;
      }
      if (theirs === null) {
        shelf.bring((space) => isKeptThere(space, id, rev, changed, parts));
        isKept(load, thread, sizeOf(sent));
        shelf.hear((was) => (was.long.includes(id) ? { ...was, long: was.long.filter((one) => one !== id) } : was));
        if (load.since === rev - 1) isHere(load, rev);
        if (shelf.thread(id)) return;
        // It was deleted here while it was on its way.
        shelf.hear((was) => (was.gone.includes(id) ? was : { ...was, gone: [...was.gone, id] }));
        return goUpSoon();
      }
      if (take(load, [theirs])) return;
      // What cannot be read here is not written over either.
      if (shelf.thread(id)?.carried?.rev !== theirs.rev) refused.set(id, changed);
    } catch (error) {
      if (isFull(error)) cramped.set(id, sizeOf(sent));
      if (!(error instanceof ApiError && (error.code === 'bad_request' || error.code === 'too_long'))) throw error;
      // Signing out has words of its own for what did not go, and is the only one to send what is not open on the page.
      if (error.code === 'too_long' && isOpen(load) && !sayTooLong(load, thread)) return;
      refused.set(id, changed);
      return;
    } finally {
      if (going.get(id) === changed) going.delete(id);
    }
  }
}

/** Tells the server what was deleted here. One that it never had is gone there too. */
async function drop(load: Load, id: string, last = false) {
  const { player, shelf } = load;
  const rev = await api.dropThread(id, last, player).then(
    (answer) => answer.rev,
    (error: unknown) => {
      if (error instanceof ApiError && error.code === 'not_found') return null;
      throw error;
    },
  );
  if (isPast(load)) return;
  shelf.hear((was) => ({ ...was, gone: was.gone.filter((one) => one !== id) }));
  if (rev !== null) shelf.bring((space) => isDeletedThere(space, id, rev));
}

/**
 * One that the server trips over does not hold up the others. It fails afterwards, with the first trouble there was. A
 * thread that the server has no room for is tried again like any other, and the player hears once what makes room.
 */
async function sendAll(load: Load) {
  let trouble: unknown = null;
  const all = [...load.shelf.heard().gone.map((id) => () => drop(load, id)), ...load.shelf.get().threads.map(({ id }) => () => send(load, id))];
  for (const one of all) {
    await one().catch((error: unknown) => {
      // Away, or closed to everything that is asked.
      if (!(error instanceof ApiError) || error.status === null || error.code === 'unauthorized') throw error;
      trouble ??= error;
      if (isFull(error)) sayFull(error);
    });
  }
  if (trouble !== null) throw trouble;
}

/** The threads of any player who has some in this browser, also of one the page is not about. */
const threadsOf = (player: string | null): Load => (player === chosenPlayer() ? onPage() : loadOf(player, shelfOf(player)));

const namesOnlyHere = ({ shelf }: Load): readonly string[] => shelf.get().threads.filter(isOnlyHere).map((thread) => cut(titleOf(thread)));

/** The names of a player's threads that the server does not have as they are here. */
export const onlyHere = (player: string | null): readonly string[] => namesOnlyHere(threadsOf(player));

/**
 * Before this browser forgets everything: what has changed here of a player's threads goes up, and it is over when the
 * server has it. Fails when that cannot be now. Gives the names of the threads that did not go: the server does not take
 * them, or the coach is still at work in them.
 */
export async function allGoUp(player: string | null): Promise<readonly string[]> {
  const load = threadsOf(player);
  if (isOpen(load)) await sending;
  // It can have room again for one that it did not take before.
  load.refused.clear();
  await sendAll(load);
  return namesOnlyHere(load);
}

function goUp() {
  clearTimeout(resting);
  if (!isSomebody()) return;
  if (sending) return goUpSoon();
  waiting = null;
  sending = sendAll(onPage())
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
  const load = onPage();
  let room = LAST_WORDS;
  for (const id of workspace.heard().gone) drop(load, id, true).catch(() => undefined);
  for (const thread of workspace.get().threads.filter((one) => isDue(load, one, true))) {
    room -= sizeOf(sentOf(thread));
    send(load, thread.id, room > 0).catch(() => undefined);
  }
}

/** Begins to send what changes here. Gives what ends it. */
export function carryOn(): () => void {
  let before = workspace.get().threads;
  const leave = workspace.subscribe(() => {
    const load = open;
    if (!load || isPast(load)) return void comeIn();
    const { threads } = workspace.get();
    if (threads !== before && (threads.length !== before.length || threads.some((thread) => isDue(load, thread, false)))) goUpSoon();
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
