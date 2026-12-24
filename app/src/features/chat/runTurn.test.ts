/** How a turn ends when something goes wrong while the answer is read. */
import type { ChatEvent } from '@/api/types';

import { chatReducer, INITIAL_CHAT_STATE, type ChatState } from './chatReducer';
import { runTurn } from './runTurn';

const mockFetch = jest.fn();
jest.mock('expo/fetch', () => ({ fetch: (...args: unknown[]) => mockFetch(...args) as unknown }));

const user = { kind: 'user', id: 'u1', text: 'Show me', createdAt: '2026-12-24T00:00:00Z' } as const;
const sse = ({ event, data }: ChatEvent) => new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
const EVENTS: readonly ChatEvent[] = [
  { event: 'session', data: { session_id: 's1', turn: 1 } },
  { event: 'text_delta', data: { text: 'Look ' } },
  { event: 'watch', data: { on: true } },
  { event: 'text_delta', data: { text: 'here.' } },
  { event: 'done', data: {} },
];

/** The server sends these events, and then the connection breaks. */
async function asks(events: readonly ChatEvent[], onEvent: (event: ChatEvent) => void = () => undefined) {
  const chunks = events.map(sse);
  const cancel = jest.fn().mockResolvedValue(undefined);
  const read = async () => {
    if (chunks.length === 0) throw new TypeError('Failed to fetch');
    return { done: false, value: chunks.shift() };
  };
  mockFetch.mockResolvedValue({ ok: true, status: 200, headers: { get: () => null }, body: { getReader: () => ({ read, cancel }) } });
  let state: ChatState = INITIAL_CHAT_STATE;
  await runTurn({ sessionId: () => state.sessionId, dispatch: (action) => (state = chatReducer(state, action)), onStart: () => undefined, onEvent }, user, false);
  return { state, cancel, unread: chunks.length };
}

test('an answer whose connection breaks is dropped, and can be asked for again', async () => {
  const { state } = await asks(EVENTS.slice(0, 2));
  expect(state).toMatchObject({ turn: { status: 'idle' }, error: { kind: 'dropped', retryOf: 'u1' } });
});

test('a fault of the app at an event ends the answer as a failure, and not as a broken connection', async () => {
  const { state, cancel, unread } = await asks(EVENTS, (event) => {
    if (event.event === 'watch') throw new TypeError('Cannot read properties of undefined');
  });
  expect(state).toMatchObject({ turn: { status: 'idle' }, error: { kind: 'failed', retryOf: 'u1' } });
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(unread).toBe(2);
});
