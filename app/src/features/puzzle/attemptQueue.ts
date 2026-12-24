// Attempts are posted once per puzzle, and drill results once per finished line. If the backend cannot be reached, they wait on the
// device and are sent the next time a puzzle screen opens or another attempt goes out.
import { api, ApiError } from '@/api/client';
import type { AttemptRequest, LessonProgressRequest } from '@/api/types';
import { fields, known, list, text } from '@/lib/check';
import { localId } from '@/lib/ids';
import { readJson, writeJson } from '@/lib/storage';

import { readAttempt } from './puzzleMachine';

const KEY = 'chess-coach.pending-attempts.v1';

interface QueuedAttempt {
  readonly id: string;
  readonly attempt?: AttemptRequest;
  readonly drill?: LessonProgressRequest;
}

/** Results the device would not keep, because its storage is full or blocked. They last until the app closes. */
let unkept: readonly QueuedAttempt[] = [];
let flushing: Promise<void> | null = null;

function isPermanent(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'not_found' || error.code === 'bad_request');
}

function readQueued(value: unknown): QueuedAttempt | null {
  const { id, attempt, drill } = fields(value);
  const whole = text(id) !== null && (readAttempt(attempt) !== null || text(fields(drill).lesson_id) !== null);
  return whole ? (value as QueuedAttempt) : null;
}

/** What waits on the device. What is no result is left out, so that it cannot hold up the others. */
async function kept(): Promise<readonly QueuedAttempt[]> {
  return known(list(await readJson<unknown>(KEY)).map(readQueued));
}

export const submitAttempt = (attempt: AttemptRequest): Promise<void> => submit({ attempt });
export const submitDrill = (drill: LessonProgressRequest): Promise<void> => submit({ drill });

/** Results on their way into the queue. */
let joining: Promise<unknown> = Promise.resolve();

/** Changes what is kept, with no other window of the browser changing it at the same time. */
async function change(how: (queue: readonly QueuedAttempt[]) => readonly QueuedAttempt[]): Promise<void> {
  const write = async () => writeJson(KEY, how(await kept()));
  const locks = typeof navigator === 'undefined' ? undefined : (navigator as { readonly locks?: LockManager }).locks;
  // A page over plain http on the home network has no locks, and neither does the phone app, which has one window.
  if (locks) await locks.request(KEY, write);
  else await write();
}

async function submit(result: Omit<QueuedAttempt, 'id'>): Promise<void> {
  const queued = { id: localId('att'), ...result };
  const joined = change((queue) => [...queue, queued]);
  joining = Promise.allSettled([joining, joined]);
  await joined;
  if (!(await kept()).some((one) => one.id === queued.id)) unkept = [...unkept, queued];
  // A flush already running may have read the queue before this attempt joined it.
  if (flushing) await flushing;
  await flushAttempts();
}

/** For what is decided by the results so far: also one that came a moment ago is sent, if the server can be reached. */
export async function settleAttempts(): Promise<void> {
  await joining;
  if (flushing) await flushing;
  await flushAttempts();
}

export function flushAttempts(): Promise<void> {
  flushing ??= (async () => {
    try {
      const sent = new Set<string>();
      for (const queued of [...(await kept()), ...unkept]) {
        try {
          // Two windows can send the same result. It carries its own id, so the server can count it once.
          if (queued.attempt) await api.postAttempt({ ...queued.attempt, id: queued.id });
          if (queued.drill) await api.postLessonProgress({ ...queued.drill, id: queued.id });
          sent.add(queued.id);
        } catch (error) {
          // The backend refused it for good (its set is gone, or the puzzle is not in it): sending it
          // again cannot help. Anything else, such as being unreachable, waits for next time.
          if (isPermanent(error)) sent.add(queued.id);
        }
      }
      // Re-read so attempts queued while this flush ran are kept.
      const waiting = (queued: QueuedAttempt) => !sent.has(queued.id);
      unkept = unkept.filter(waiting);
      await change((queue) => queue.filter(waiting));
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}
