import type { AssistantItem } from '@/features/chat/chatReducer';

import type { Thread } from '../../store/model';
import { firstWords } from './aloud';
import { doingWords, readingItem, SUITS, suits } from './told';

jest.mock('@/api/client', () => ({ api: {} }));

const said = (text: string): AssistantItem => ({ kind: 'assistant', id: 'a', parts: [{ kind: 'text', id: 'p', text }], createdAt: '2026-12-24T00:00:00Z', status: 'done' });
const thread = (items: readonly AssistantItem[], choices: Thread['choices'] = null) => ({ chat: { items }, choices }) as unknown as Thread;

test('the question of the coach is read with the answers there are', () => {
  expect(firstWords(thread([said(SUITS)], suits('new')))).toBe('Shall we find out what suits you? 1: Give me a few puzzles. 2: Show me how a game is won. 3: Play a game with me.');
});

test('what is being done is read too', () => {
  expect(firstWords(thread([readingItem({ since: '2026-09-27', games: 0, asleep: false, today: '2026-12-27' }, doingWords(null), true)]))).toMatch(/^I am fetching your games since 27 September\. The first ones are ready in a few minutes, and I carry on if you close the page\. Try this while you wait\./);
});

test('on a board alone there is nothing to read', () => {
  expect(firstWords(thread([]))).toBe('');
});
