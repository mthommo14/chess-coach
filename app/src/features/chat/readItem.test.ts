/** What was said, read out of storage: whatever cannot be drawn is left out, and the rest stays. */
import type { BoardEvent, BoardState } from '@/api/types';

import type { AssistantItem, AssistantPart, TranscriptItem } from './chatReducer';
import { readItem } from './readItem';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const createdAt = '2026-12-24T00:00:00Z';
const event: BoardEvent = { id: 'e', kind: 'position', fen: START, orientation: 'white', caption: 'The start.', arrows: [{ from: 'e2', to: 'e4', tone: 'good' }], highlights: ['e4'], moves: [], prompt: null, answers: [], answer_kind: null };
const board: BoardState = { mode: 'free', event_id: null, puzzle: null, orientation: 'white', start_fen: START, moves: [{ uci: 'e2e4', san: 'e4', by: 'me' }], fen: START, answer: null };
const parts: readonly AssistantPart[] = [
  { kind: 'tool', id: '1', toolId: 't', name: 'show_position', label: 'Showing it', status: 'ok', summary: null },
  { kind: 'board', id: '2', event },
  { kind: 'text', id: '3', text: 'Look here.' },
];
const answer: AssistantItem = { kind: 'assistant', id: 'a', createdAt, status: 'done', parts, turn: 3, heard: { verdict: 'missed', words: null }, local: 1 };
const written = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;
const reads = (value: unknown) => readItem(written(value));

test('what is whole comes back as it was', () => {
  const items: readonly TranscriptItem[] = [
    { kind: 'user', id: 'u', text: 'Why?', createdAt, board, about: 'A game', answer: { move: '1.e4', correct: true } },
    { kind: 'user', id: 'u', text: 'Why?', createdAt, board: null },
    { kind: 'notice', id: 'n', text: 'A new game.', createdAt, local: 0 },
    { ...answer, status: 'streaming' },
    { ...answer, parts: [], board },
  ];
  for (const item of items) expect(reads(item)).toEqual(item);
});

test('a part of an answer that does not fit is left out, and an answer that had nothing else goes', () => {
  const { moves: _, ...old } = event;
  const broken = [{ kind: 'board', id: 'x', event: old }, { kind: 'puzzle_set', id: 'y', set: { id: 's' } }, { kind: 'text', id: 'z' }, { kind: 'of_tomorrow', id: 'q' }];
  expect(reads({ ...answer, parts: [...broken, ...parts] })).toEqual(answer);
  expect(reads({ ...answer, parts: broken })).toBeNull();
});

test('a board or a word about it that does not fit is none, and one that was never there stays away', () => {
  const user = { kind: 'user', id: 'u', text: 'Why?', createdAt };
  expect(reads({ ...user, board: { ...board, puzzle: { index: 0 } }, answer: { move: 4 } })).toEqual({ ...user, board: null, answer: null });
  expect((reads(user) as { board?: unknown }).board).toBeUndefined();
  expect(reads({ ...answer, heard: { verdict: 'loved' } })).toEqual({ ...answer, heard: null });
});

test('what is no line of a talk is nothing', () => {
  const { id: _, ...nameless } = answer;
  for (const value of [null, 'Why?', {}, nameless, { ...answer, kind: 'of_tomorrow' }, { ...answer, parts: 'none' }, { ...answer, status: 'lost' }, { kind: 'user', id: 'u', createdAt }]) expect(reads(value)).toBeNull();
});
