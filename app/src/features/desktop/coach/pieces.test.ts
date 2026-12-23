import type { TranscriptItem } from '@/features/chat/chatReducer';

import { pieceLesson, withLesson } from './pieces';

const asks = (text: string) => [{ kind: 'user', id: 'u', text, createdAt: '', board: null }] as unknown as TranscriptItem[];
const note = (text: string) => pieceLesson(asks(text))?.start?.note ?? null;

test('who asks how a piece moves has the lesson about it to press', () => {
  expect(['How does the pawn move?', 'how do knights move', 'How can a horse jump?', 'How do I move the queen?', 'hi! how does the king go'].map(note)).toEqual([
    'first-steps/1-pawn', 'first-steps/5-knight', 'first-steps/5-knight', 'first-steps/4-queen', 'first-steps/6-king',
  ]);
});

test('any other question about a piece is left to the coach', () => {
  for (const text of ['How do I win a pawn?', 'How good is my knight?', 'How does the king side attack go?', 'Is my knight on f3 in danger?', 'How do rook endgames work?', 'Show me how the pawn moves.']) expect(note(text)).toBeNull();
});

test('it stands before the answers of the coach, once', () => {
  const other = { label: 'Why?', message: 'Why?', detail: null, start: null };
  const both = withLesson({ prompt: 'What next?', options: [other] }, asks('How does the rook move?'))!;
  expect(both.options.map(({ label }) => label)).toEqual(['Show me how the rook moves', 'Why?']);
  expect(withLesson(both, asks('How does the rook move?'))).toBe(both);
  expect(withLesson(null, asks('Thanks'))).toBeNull();
});
