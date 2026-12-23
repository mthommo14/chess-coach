import type { AssistantItem } from '@/features/chat/chatReducer';

import { plainWords, spokenAnswer } from './spoken';
import { troubleText } from './trouble';

const answer = (text: string, status: AssistantItem['status'] = 'done'): AssistantItem => ({ kind: 'assistant', id: 'a', createdAt: '', status, parts: [{ kind: 'text', id: 't', text }] });

test('an answer is read without its signs, with its moves in words', () => {
  expect(spokenAnswer(answer('**Yes.** After 7.Nxf7 the king takes.\n\n- one\n- *two*'), null)).toBe('Yes. After 7, knight takes f7 the king takes. one. two.');
  expect(plainWords('# The plan\n\nSee [the note](https://example.org).\n\n| a | b |\n|---|---|\n| 1 | 2 |')).toBe('The plan. See the note. a, b. 1, 2.');
});

test('the answers to press come after it, and a stopped answer says so', () => {
  const choices = { prompt: 'What next?', options: [{ label: 'Show me a trap', message: '', detail: null, start: null }, { label: 'Play it', message: '', detail: null, start: null }] };
  expect(spokenAnswer(answer('That is it.'), choices)).toBe('That is it. What next? 1: Show me a trap. 2: Play it.');
  expect(spokenAnswer(answer('That', 'stopped'), null)).toBe('That. Stopped.');
});

test('trouble is said with what to do about it', () => {
  const error = (kind: Parameters<typeof troubleText>[0]['kind']) => ({ kind, message: 'From the server.', retryOf: 'u' });
  expect(troubleText(error('failed'), false, true)).toBe('From the server.');
  expect(troubleText(error('unreachable'), false, true)).toBe('ChessBrain is not running. Start it again and this page carries on.');
  expect(troubleText(error('unreachable'), true, false)).toBe('You are offline. The board and Stockfish still work.');
});
