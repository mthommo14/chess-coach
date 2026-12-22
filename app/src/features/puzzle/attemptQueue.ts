// Attempts are posted once per puzzle. If the backend cannot be reached, they wait here and
// are sent the next time a puzzle screen opens or another attempt goes out.
import { api, ApiError } from '@/api/client';
import type { AttemptRequest } from '@/api/types';
import { localId } from '@/lib/ids';
import { readJson, writeJson } from '@/lib/storage';

const KEY = 'chess-coach.pending-attempts.v1';

interface QueuedAttempt {
  readonly id: string;
  readonly attempt: AttemptRequest;
}

let flushing: Promise<void> | null = null;

function isPermanent(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'not_found' || error.code === 'bad_request');
}

async function pending(): Promise<QueuedAttempt[]> {
  return (await readJson<QueuedAttempt[]>(KEY)) ?? [];
}

export async function submitAttempt(attempt: AttemptRequest): Promise<void> {
  await writeJson(KEY, [...(await pending()), { id: localId('att'), attempt }]);
  // A flush already running may have read the queue before this attempt joined it.
  if (flushing) await flushing;
  await flushAttempts();
}

export function flushAttempts(): Promise<void> {
  flushing ??= (async () => {
    try {
      const sent = new Set<string>();
      for (const queued of await pending()) {
        try {
          await api.postAttempt(queued.attempt);
          sent.add(queued.id);
        } catch (error) {
          // The backend refused it for good (its set is gone, or the puzzle is not in it): sending it
          // again cannot help. Anything else, such as being unreachable, waits for next time.
          if (isPermanent(error)) sent.add(queued.id);
        }
      }
      // Re-read so attempts queued while this flush ran are kept.
      await writeJson(KEY, (await pending()).filter((queued) => !sent.has(queued.id)));
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}
