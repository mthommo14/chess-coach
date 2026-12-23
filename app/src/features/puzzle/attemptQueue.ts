// Attempts are posted once per puzzle, and drill results once per finished line. If the backend cannot be reached, they wait on the
// device and are sent the next time a puzzle screen opens or another attempt goes out.
import { api, ApiError } from '@/api/client';
import type { AttemptRequest, LessonProgressRequest } from '@/api/types';
import { localId } from '@/lib/ids';
import { readJson, writeJson } from '@/lib/storage';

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

async function kept(): Promise<QueuedAttempt[]> {
  return (await readJson<QueuedAttempt[]>(KEY)) ?? [];
}

export const submitAttempt = (attempt: AttemptRequest): Promise<void> => submit({ attempt });
export const submitDrill = (drill: LessonProgressRequest): Promise<void> => submit({ drill });

async function submit(result: Omit<QueuedAttempt, 'id'>): Promise<void> {
  const queued = { id: localId('att'), ...result };
  await writeJson(KEY, [...(await kept()), queued]);
  if (!(await kept()).some((one) => one.id === queued.id)) unkept = [...unkept, queued];
  // A flush already running may have read the queue before this attempt joined it.
  if (flushing) await flushing;
  await flushAttempts();
}

export function flushAttempts(): Promise<void> {
  flushing ??= (async () => {
    try {
      const sent = new Set<string>();
      for (const queued of [...(await kept()), ...unkept]) {
        try {
          // The id goes along, so one the backend already has, but whose answer got lost, is not counted twice.
          const attempt = queued.attempt && { ...queued.attempt, id: queued.id };
          const drill = queued.drill && { ...queued.drill, id: queued.id };
          if (attempt) await api.postAttempt(attempt);
          if (drill) await api.postLessonProgress(drill);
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
      await writeJson(KEY, (await kept()).filter(waiting));
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}
