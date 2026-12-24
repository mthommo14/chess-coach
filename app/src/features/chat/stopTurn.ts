// Stop for a turn of the phone's chat. The server can only stop an answer in a conversation that it has named, and a
// first question is in none until its `session` event is here.
import { api } from '@/api/client';

/** If the stream has not ended this long after Stop, drop it locally. */
export const STOP_GRACE_MS = 5000;
/** How long a Stop waits for the server to name the conversation of a first question. */
export const SESSION_MS = 15_000;

export interface Stop {
  /** Stops the answer on the server, at once or as soon as its conversation is known. */
  readonly ask: (sessionId: string | null) => void;
  /** The server has named the conversation. */
  readonly found: (sessionId: string) => void;
}

/** The Stop of one stream. `still` says whether that stream is the one that runs. */
export function stopFor(controller: AbortController, still: () => boolean): Stop {
  let wanted = false;
  const end = () => controller.abort();
  const endAfter = (ms: number) => setTimeout(() => still() && end(), ms);
  const stop = (sessionId: string) => {
    api.interrupt(sessionId).catch(end);
    endAfter(STOP_GRACE_MS);
  };
  return {
    ask: (sessionId) => {
      if (sessionId) return stop(sessionId);
      wanted = true;
      endAfter(SESSION_MS);
    },
    found: (sessionId) => {
      if (!wanted) return;
      wanted = false;
      stop(sessionId);
    },
  };
}
