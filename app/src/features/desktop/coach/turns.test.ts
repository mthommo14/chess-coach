import { api, streamChat } from '@/api/client';
import type { ChatEvent, ChatTurn } from '@/api/types';

import { workspace } from '../store/workspace';
import { ask } from './turns';

jest.mock('@/api/client', () => ({
  ...jest.requireActual('@/api/client'),
  streamChat: jest.fn(),
  api: { chat: jest.fn(), jobs: () => Promise.resolve([]) },
}));

const stream = streamChat as jest.Mock;
const kept = api.chat as jest.Mock;

const said: ChatEvent = { event: 'text_delta', data: { text: 'Take the knight.' } };
const turn = (changes: Partial<ChatTurn>): ChatTurn => ({ message: 'Why?', board: null, status: 'done', events: [said], created_at: '2026-01-01T00:00:00Z', ...changes });
/** The server takes the question, and then the connection goes. */
const cutOff = async (_request: unknown, onEvent: (event: ChatEvent) => void) => {
  onEvent({ event: 'session', data: { session_id: 's1' } });
  return { completed: false };
};
const chat = () => workspace.active().chat;
const words = () => chat().items.flatMap((item) => (item.kind === 'assistant' ? item.parts.map((part) => (part.kind === 'text' ? part.text : part.kind)) : [item.text]));

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  workspace.change((tab) => ({ ...tab, chat: { sessionId: null, items: [], turn: { status: 'idle', startedAt: null, assistantId: null }, error: null } }));
});
afterEach(() => jest.useRealTimers());

test('an answer that was cut off is read back once the server has finished it', async () => {
  stream.mockImplementation(cutOff);
  kept.mockResolvedValueOnce([turn({ status: 'running', events: [] })]).mockResolvedValueOnce([turn({})]);
  ask(workspace.active().id, 'Why?');
  await jest.advanceTimersByTimeAsync(100);
  expect(chat().turn.status).toBe('running');
  expect(chat().error).toBeNull();
  await jest.advanceTimersByTimeAsync(3000);
  expect(chat().turn.status).toBe('idle');
  expect(words()).toEqual(['Why?', 'Take the knight.']);
  expect(stream).toHaveBeenCalledTimes(1);
});

test('a question the server never got, or cannot say anything about, keeps its Retry', async () => {
  stream.mockImplementation(cutOff);
  kept.mockResolvedValueOnce([turn({ message: 'Something before that' })]).mockRejectedValueOnce(new Error('down'));
  for (const question of ['Why?', 'Why not?']) {
    ask(workspace.active().id, question);
    await jest.advanceTimersByTimeAsync(100);
    expect(chat().turn.status).toBe('idle');
    expect(chat().error).toMatchObject({ kind: 'dropped', retryOf: expect.any(String) });
  }
  expect(kept).toHaveBeenCalledTimes(2);
});
