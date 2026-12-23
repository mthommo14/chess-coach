import { INITIAL_CHAT_STATE, type TranscriptItem } from '@/features/chat/chatReducer';

import { freeBoard, type Board, type Thread } from '../store/model';
import { CLUE, withoutLateClue } from './late';

const on = (puzzle: string) => ({ ...freeBoard('b'), subject: { kind: 'puzzles', id: 's', session: { puzzle: { puzzle: { id: puzzle } } } } }) as unknown as Board;
const asked = (text: string) => ({ kind: 'user', id: 'q', text, createdAt: '', board: { puzzle: { puzzle_id: 'one' } } }) as unknown as TranscriptItem;
const before = { kind: 'notice', id: 'n' } as unknown as TranscriptItem;
const thread = (text: string, puzzle: string) => ({ boards: [on(puzzle)], active: 'b', chat: { ...INITIAL_CHAT_STATE, items: [before, asked(text)], error: { kind: 'dropped', message: '', retryOf: 'q' } } }) as unknown as Thread;

test('a clue that failed goes with its puzzle, and a question of my own stays to be sent again', () => {
  expect(withoutLateClue(thread(CLUE, 'two')).chat).toMatchObject({ items: [before], error: null });
  for (const same of [thread(CLUE, 'one'), thread('Why not Nf3?', 'two')]) expect(withoutLateClue(same)).toBe(same);
});
