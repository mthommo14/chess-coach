// One turn with the coach from send to done, for whoever keeps the transcript: the phone's chat or one of the
// workspace's boards.
import { ApiError, streamChat } from '@/api/client';
import { ChatProtocolError } from '@/api/sse';
import type { ChatEvent } from '@/api/types';
import { localId } from '@/lib/ids';

import type { ChatAction, UserItem } from './chatReducer';

export interface TurnHost {
  /** The conversation as it is now; null starts a new one. */
  readonly sessionId: () => string | null;
  readonly dispatch: (action: ChatAction) => void;
  /** Called with what stops the stream, each time one starts. */
  readonly onStart: (controller: AbortController) => void;
  /** An event the transcript has already taken in. */
  readonly onEvent?: (event: ChatEvent) => void;
  /** Whether the server answered. */
  readonly onReach?: (reached: boolean) => void;
}

export async function runTurn(host: TurnHost, user: UserItem, retry: boolean): Promise<void> {
  // At most two tries: the second only when the backend no longer has the saved conversation.
  let resend = retry;
  let newConversation = false;
  for (;;) {
    const assistantId = localId('a');
    const sessionId = newConversation ? null : host.sessionId();
    host.dispatch({ type: 'turn_started', user, assistantId, now: new Date().toISOString(), retry: resend });
    const controller = new AbortController();
    host.onStart(controller);
    try {
      const result = await streamChat(
        { session_id: sessionId, message: user.text, ...(user.board ? { board: user.board } : {}) },
        (event) => {
          host.dispatch({ type: 'event', event, partId: localId('p') });
          host.onEvent?.(event);
        },
        controller.signal,
      );
      host.onReach?.(true);
      if (!result.completed) host.dispatch({ type: 'stream_closed_early' });
    } catch (error) {
      if (controller.signal.aborted) {
        host.dispatch({ type: 'stream_closed_early' });
      } else if (error instanceof ApiError && error.code === 'not_found' && sessionId !== null) {
        // The backend no longer has this conversation (its state was reset): carry on in a new one.
        host.dispatch({ type: 'session_lost', noticeId: localId('n'), now: new Date().toISOString() });
        resend = true;
        newConversation = true;
        continue;
      } else if (error instanceof ApiError) {
        if (error.code === 'unavailable') host.onReach?.(false);
        host.dispatch({ type: 'turn_failed', code: error.code, message: error.message });
      } else {
        const message = error instanceof ChatProtocolError ? error.message : "Something went wrong while reading the coach's reply.";
        host.dispatch({ type: 'event', event: { event: 'error', data: { code: 'internal', message } }, partId: localId('p') });
      }
    }
    return;
  }
}
