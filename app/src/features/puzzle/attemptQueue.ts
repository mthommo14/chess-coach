// Attempts are posted once per puzzle, and drill results once per finished line. If the backend cannot be reached, they wait on the
// device and are sent the next time a puzzle screen opens or another attempt goes out.
import { api, ApiError } from '@/api/client';
import { chosenPlayer } from '@/api/player';
import { serverNow } from '@/api/server';
import type { AttemptRequest, LessonProgressRequest } from '@/api/types';
import { fields, known, list, text } from '@/lib/check';
import { localId } from '@/lib/ids';
import { readJson, writeJson } from '@/lib/storage';

import { readAttempt } from './puzzleMachine';

export const ATTEMPTS_KEY = 'chess-coach.pending-attempts.v1';

/** Each player has a queue of their own, and what is in it is sent as theirs. */
type Whose = string | null;

interface QueuedAttempt {
  readonly id: string;
  readonly attempt?: AttemptRequest;
  readonly drill?: LessonProgressRequest;
}

/** How sending a queue went. */
interface Sent {
  /** Results that the backend refused for good. */
  readonly refused: number;
  /** Why something still waits, or null when nothing does. */
  readonly trouble: unknown;
}

/** Results the device would not keep, because its storage is full or blocked. They last until the app closes. */
const unkept = new Map<Whose, readonly QueuedAttempt[]>();
const flushing = new Map<Whose, Promise<Sent>>();

/** The player keeps as much as the hosted copy lets them, so there is no room there for this. */
export const isFull = (error: unknown): error is ApiError => error instanceof ApiError && error.code === 'full';

function isPermanent(error: unknown): boolean {
  return isFull(error) || (error instanceof ApiError && (error.code === 'not_found' || error.code === 'bad_request'));
}

/** Who tells the player that nothing more is kept, in the words of the server. */
let tellFull: ((says: string) => void) | null = null;
/** They have been told, and nothing was kept since. Each puzzle and each thread after it would only say the same. */
let isTold = false;

/** Runs the first time that a result or a thread is refused because there is no room, and again only after there was room. */
export function onFull(tell: (says: string) => void): () => void {
  tellFull = tell;
  return () => {
    if (tellFull === tell) tellFull = null;
  };
}

/** The phone app has no document. */
const isHidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export function sayFull({ message }: ApiError) {
  if (isTold || !tellFull || isHidden()) return;
  isTold = true;
  tellFull(message);
}

/** Something was kept that needed room, so the player is told again when there is no room the next time. */
export function hadRoom() {
  isTold = false;
}

/** Who reads again what the results change. */
let tellGone: (() => void) | null = null;

/** Runs each time that results have gone to the backend, whoever sent them. */
export function onGone(tell: () => void): () => void {
  tellGone = tell;
  return () => {
    if (tellGone === tell) tellGone = null;
  };
}

/** Nobody answered, or only something in between did. */
const reachedNobody = (error: unknown): boolean => error instanceof ApiError && error.code === 'unavailable' && (error.status === null || serverNow().away);

function readQueued(value: unknown): QueuedAttempt | null {
  const { id, attempt, drill } = fields(value);
  const whole = text(id) !== null && (readAttempt(attempt) !== null || text(fields(drill).lesson_id) !== null);
  return whole ? (value as QueuedAttempt) : null;
}

/** What waits on the device. What is no result is left out, so that it cannot hold up the others. */
async function kept(player: Whose): Promise<readonly QueuedAttempt[]> {
  return known(list(await readJson<unknown>(ATTEMPTS_KEY, player)).map(readQueued));
}

const waiting = async (player: Whose): Promise<readonly QueuedAttempt[]> => [...(await kept(player)), ...(unkept.get(player) ?? [])];

export const submitAttempt = (attempt: AttemptRequest): Promise<void> => submit({ attempt });
export const submitDrill = (drill: LessonProgressRequest): Promise<void> => submit({ drill });

/** Results on their way into the queue. */
let joining: Promise<unknown> = Promise.resolve();

/** Changes what is kept, with no other window of the browser changing it at the same time. */
async function change(player: Whose, how: (queue: readonly QueuedAttempt[]) => readonly QueuedAttempt[]): Promise<void> {
  const write = async () => writeJson(ATTEMPTS_KEY, how(await kept(player)), player);
  const locks = typeof navigator === 'undefined' ? undefined : (navigator as { readonly locks?: LockManager }).locks;
  // A page over plain http on the home network has no locks, and neither does the phone app, which has one window.
  if (locks) await locks.request(ATTEMPTS_KEY, write);
  else await write();
}

async function submit(result: Omit<QueuedAttempt, 'id'>): Promise<void> {
  const player = chosenPlayer();
  const queued = { id: result.attempt?.id ?? localId('att'), ...result };
  const joined = change(player, (queue) => [...queue, queued]);
  joining = Promise.allSettled([joining, joined]);
  await joined;
  if (!(await kept(player)).some((one) => one.id === queued.id)) unkept.set(player, [...(unkept.get(player) ?? []), queued]);
  // A flush already running may have read the queue before this attempt joined it.
  await flushing.get(player);
  await flush(player);
}

async function settle(player: Whose): Promise<Sent> {
  await joining;
  await flushing.get(player);
  return flush(player);
}

/** For what is decided by the results so far: also one that came a moment ago is sent, if the server can be reached. */
export async function settleAttempts(): Promise<void> {
  await settle(chosenPlayer());
}

/**
 * Before this device forgets everything: the results of a player go to the backend. Fails when one did not go for a
 * reason that may pass. Gives how many the backend refused for good.
 */
export async function allAttemptsGoUp(player: Whose): Promise<number> {
  const { refused, trouble } = await settle(player);
  if (trouble !== null) throw trouble;
  return refused;
}

/** How many results of a player have not been sent. */
export const attemptsWaiting = async (player: Whose): Promise<number> => (await waiting(player)).length;

export async function flushAttempts(): Promise<void> {
  await flush(chosenPlayer());
}

function flush(player: Whose): Promise<Sent> {
  const running = flushing.get(player);
  if (running) return running;
  const next = send(player).finally(() => flushing.delete(player));
  flushing.set(player, next);
  return next;
}

async function send(player: Whose): Promise<Sent> {
  const done = new Set<string>();
  let refused = 0;
  let trouble: unknown = null;
  for (const queued of await waiting(player)) {
    try {
      // Two windows can send the same result. It carries its own id, so the server can count it once.
      if (queued.attempt) await api.postAttempt({ ...queued.attempt, id: queued.id }, player);
      if (queued.drill) await api.postLessonProgress({ ...queued.drill, id: queued.id }, player);
      done.add(queued.id);
      hadRoom();
    } catch (error) {
      // The backend refused it for good (its set is gone, the puzzle is not in it, or there is no room): sending it
      // again and again cannot help. Anything else, such as being unreachable, waits for next time.
      if (isPermanent(error)) {
        done.add(queued.id);
        refused += 1;
        if (isFull(error)) sayFull(error);
      } else {
        trouble ??= error;
        // Those after it would wait just as long for nobody.
        if (reachedNobody(error)) break;
      }
    }
  }
  // Re-read so attempts queued while this flush ran are kept.
  const stays = (queued: QueuedAttempt) => !done.has(queued.id);
  unkept.set(player, (unkept.get(player) ?? []).filter(stays));
  await change(player, (queue) => queue.filter(stays));
  if (done.size > 0) tellGone?.();
  return { refused, trouble };
}
