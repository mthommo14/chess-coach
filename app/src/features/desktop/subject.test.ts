import type { BoardEvent, BoardState } from '@/api/types';
import type { TranscriptItem, UserItem } from '@/features/chat/chatReducer';
import { START_FEN } from '@/features/practice/practiceModel';

import { chatSubject, messageSubject, newSubject } from './subject';

const FEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const board = (more: Partial<BoardState> = {}) => ({ mode: 'free', event_id: null, puzzle: null, orientation: 'white', start_fen: FEN, moves: [], fen: FEN, answer: null, ...more }) as BoardState;
const asked = (id: string, about: string | null, on: BoardState | null = board()): UserItem => ({ kind: 'user', id, text: 'Why?', createdAt: '', board: on, about });
const event = { id: 'board_1', kind: 'line', fen: FEN, orientation: 'white', caption: 'After 1...e5', moves: [] } as unknown as BoardEvent;
const answer = (id: string, ...events: BoardEvent[]): TranscriptItem => ({
  kind: 'assistant', id, createdAt: '', status: 'done',
  parts: [{ kind: 'text', id: `${id}t`, text: 'So.' }, ...events.map((one) => ({ kind: 'board' as const, id: one.id, event: one }))],
});

test('a message is about what was on the board, or its position when it has no name', () => {
  expect(messageSubject(asked('a', 'Puzzle 3 of 10, Forks'))?.name).toBe('Puzzle 3 of 10, Forks');
  expect(messageSubject(asked('a', null))?.name).toBe('Move 2, White to play');
  expect(messageSubject(asked('a', null, null))).toBeNull();
  expect(messageSubject(asked('a', null, board({ fen: START_FEN })))).toBeNull();
});

test('an answer is about the last thing it put on the board, or else what it was asked about', () => {
  expect(chatSubject([])).toBeNull();
  expect(chatSubject([asked('a', 'Puzzle 1 of 2, Forks'), answer('b')])?.name).toBe('Puzzle 1 of 2, Forks');
  expect(chatSubject([asked('a', 'Puzzle 1 of 2, Forks'), answer('b', event)])).toMatchObject({ name: 'After 1...e5', event });
  // Asked with the coach's own line on the board: that line is the subject.
  expect(chatSubject([answer('b', event), asked('c', 'After 1...e5', board({ mode: 'line', event_id: 'board_1' })), answer('d')])).toMatchObject({ event });
});

test('a message says what it is about only when that has changed', () => {
  const [first, second, third] = [asked('a', 'Move 9 against Alex'), asked('c', 'Move 9 against Alex'), asked('e', 'Puzzle 1 of 2, Forks')];
  const items = [first, answer('b'), second, answer('d'), third];
  expect(items.map((item) => (item.kind === 'user' ? newSubject(items, item) : '-'))).toEqual(['Move 9 against Alex', '-', null, '-', 'Puzzle 1 of 2, Forks']);
  const shown = asked('c', 'After 1...e5', board({ mode: 'line', event_id: 'board_1' }));
  expect(newSubject([first, answer('b', event), shown], shown)).toBeNull();
});
