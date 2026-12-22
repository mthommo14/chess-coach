import type { ChatEvent } from '@/api/types';

import { chatReducer, INITIAL_CHAT_STATE, type ChatAction, type TurnError, type UserItem } from './chatReducer';
import { errorText } from './turnError';

const user: UserItem = { kind: 'user', id: 'u1', text: 'Why?', createdAt: '2026-12-20T03:15:00Z' };
const started = chatReducer(INITIAL_CHAT_STATE, { type: 'turn_started', user, assistantId: 'a1', now: '2026-12-20T03:15:00Z' });
const after = (action: ChatAction): TurnError => chatReducer(started, action).error!;
const failed = (data: Extract<ChatEvent, { event: 'error' }>['data']) => after({ type: 'event', event: { event: 'error', data }, partId: 'p1' });

describe('what a failed turn says', () => {
  it('says how to sign in when Claude is not signed in', () => {
    for (const error of [
      failed({ code: 'signed_out', message: 'Anything.' }),
      failed({ code: 'unavailable', message: 'The coach cannot sign in to Claude right now.' }),
    ]) {
      expect(error).toMatchObject({ kind: 'signed_out', retryOf: 'u1' });
      expect(errorText(error)).toMatch(/not signed in to Claude.*run claude and sign in.*Retry/);
    }
  });

  it('says how to start the server when nothing answers', () => {
    const error = after({ type: 'turn_failed', code: 'unavailable', message: 'x' });
    expect(errorText(error)).toMatch(/not answering.*scripts\/start\.sh.*Retry/);
  });

  it('says to wait when a reply is already running', () => {
    const error = after({ type: 'turn_failed', code: 'conflict', message: 'x' });
    expect(errorText(error)).toMatch(/still answering.*Wait.*Retry/);
  });

  it('passes on the server’s own words for anything else', () => {
    const busy = 'Claude is busy right now. Please try again in a minute.';
    expect(errorText(failed({ code: 'unavailable', message: busy }))).toBe(busy);
  });
});
