import { chatReducer, INITIAL_CHAT_STATE, type ChatAction, type ChatState } from '@/features/chat/chatReducer';

import { splitTurn, workOf } from './work';

const run = (state: ChatState, ...actions: ChatAction[]) => actions.reduce(chatReducer, state);
const user = (id: string) => ({ kind: 'user' as const, id, text: 'Teach me the Ponziani.', createdAt: '' });
const lesson = { id: 'lesson_1', title: 'Ponziani', opening: { name: 'Ponziani Opening', eco: 'C44' }, side: 'white' as const, line_count: 4, drilled_lines: 0, puzzle_set_id: null, created_at: '' };
const asked = run(INITIAL_CHAT_STATE, { type: 'turn_started', user: user('u2'), assistantId: 'a2', now: '' }, { type: 'event', partId: 'p0', event: { event: 'session', data: { session_id: 's1' } } });

test('says what the coach is doing in a few words, and nothing when it is not', () => {
  expect(workOf(INITIAL_CHAT_STATE)).toBeNull();
  expect(workOf(asked)).toBe('Thinking');
  const tool = (name: string) => run(asked, { type: 'event', partId: 'p1', event: { event: 'tool_start', data: { id: 't1', name, label: 'A long label about a tool' } } });
  expect(workOf(tool('analyse_position'))).toBe('Asking Stockfish');
  expect(workOf(tool('something_new'))).toBe('Working on it');
  expect(workOf(run(asked, { type: 'event', partId: 'p1', event: { event: 'text_delta', data: { text: 'So' } } }))).toBe('Checking its answer');
  expect(workOf(run(asked, { type: 'stop_requested' }))).toBe('Stopping');
});

test('a turn that opens a lesson goes on beside it and leaves a finished answer behind', () => {
  const before = run(INITIAL_CHAT_STATE, { type: 'turn_started', user: user('u1'), assistantId: 'a1', now: '' }, { type: 'event', partId: 'p', event: { event: 'done', data: {} } });
  const chat = run(before, { type: 'turn_started', user: user('u2'), assistantId: 'a2', now: '' }, { type: 'event', partId: 'p2', event: { event: 'lesson', data: { lesson } } });
  const { left, moved } = splitTurn(chat);
  expect(left.items.map((item) => item.id)).toEqual(['u1', 'a1', 'u2', 'a2']);
  expect(left.turn.status).toBe('idle');
  expect(left.items.at(-1)).toMatchObject({ status: 'done', parts: [{ kind: 'lesson' }] });
  expect(moved.items.map((item) => item.id)).toEqual(['u2', 'a2']);
  // The rest of the answer lands on the new board.
  const finished = run(moved, { type: 'event', partId: 'p3', event: { event: 'text_delta', data: { text: 'Try 4.d4.' } } }, { type: 'event', partId: 'p4', event: { event: 'done', data: {} } });
  expect(finished.items.at(-1)).toMatchObject({ status: 'done', parts: [{ kind: 'lesson' }, { kind: 'text', text: 'Try 4.d4.' }] });
});
