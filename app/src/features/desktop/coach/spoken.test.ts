import type { AssistantItem } from '@/features/chat/chatReducer';

import { plainWords, questionIn, spokenAnswer } from './spoken';
import { serverText, troubleText } from './trouble';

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

test('what the newest words ask is their last sentence', () => {
  expect(questionIn([answer('White plays **3.f4** on move three. How would you like it?')])).toBe('How would you like it?');
  expect(questionIn([answer('Is it 3.f4?')])).toBe('Is it 3.f4?');
  expect(questionIn([answer('What next? Look at the board.')])).toBeNull();
  expect(questionIn([answer('What next?'), { kind: 'user', id: 'u', text: 'The first.', createdAt: '' }])).toBeNull();
  expect(questionIn([])).toBeNull();
});

test('trouble is said with what to do about it', () => {
  const error = (kind: Parameters<typeof troubleText>[0]['kind']) => ({ kind, message: 'From the server.', retryOf: 'u' });
  expect(troubleText(error('failed'), false, false, true)).toBe('From the server.');
  expect(troubleText(error('unreachable'), true, false, true)).toBe('ChessBrain is not running. Start it again and this page carries on.');
  // A question can wait there since before the page was loaded again, and the server is long back.
  expect(troubleText(error('unreachable'), false, false, true)).toBe('Your question did not get through.');
  expect(troubleText(error('unreachable'), true, true, false)).toBe('You are offline. The board and Stockfish still work.');
});

test('what stands in the way of an answer is said before the question, one thing at a time', () => {
  const here = { away: false, newer: false, coach: 'ready' } as const;
  const local = { hosted: false, online: true, said: null } as const;
  expect(serverText(here, local)).toBeNull();
  expect(serverText({ ...here, coach: 'unknown' }, local)).toBeNull();
  expect(serverText({ ...here, away: true, newer: true }, local)?.text).toBe('ChessBrain is not running. Start it again and this page carries on.');
  expect(serverText({ ...here, away: true }, { ...local, online: false })?.text).toBe('You are offline. The board and Stockfish still work.');
  expect(serverText({ ...here, newer: true }, local)).toEqual({ text: 'ChessBrain was updated.', reload: true });
  expect(serverText({ ...here, coach: 'unavailable' }, local)?.text).toMatch(/not signed in on this computer. Open a terminal/);
  expect(serverText({ ...here, coach: 'unavailable' }, { ...local, hosted: true })?.text).not.toMatch(/terminal/);
});

test('what the talk has just said is not said twice', () => {
  const away = { away: true, newer: false, coach: 'unavailable' } as const;
  expect(serverText(away, { hosted: false, online: true, said: 'unreachable' })).toBeNull();
  expect(serverText({ ...away, away: false }, { hosted: false, online: true, said: 'signed_out' })).toBeNull();
});
