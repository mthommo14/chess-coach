import type { AssistantItem } from '@/features/chat/chatReducer';

import type { Told } from './messages';
import { plainWords, questionIn, spokenAnswer, spokenChoices, toldSince } from './spoken';
import { serverText, troubleText } from './trouble';

const answer = (text: string, status: AssistantItem['status'] = 'done'): AssistantItem => ({ kind: 'assistant', id: 'a', createdAt: '', status, parts: [{ kind: 'text', id: 't', text }] });

test('an answer is read without its signs, with its moves in words', () => {
  expect(spokenAnswer(answer('**Yes.** After 7.Nxf7 the king takes.\n\n- one\n- *two*'))).toBe('Yes. After knight takes f7 the king takes. one. two.');
  expect(plainWords('# The plan\n\nSee [the note](https://example.org).\n\n| a | b |\n|---|---|\n| 1 | 2 |')).toBe('The plan. See the note. a, b. 1, 2.');
});

test('the answers to press come after it, and a stopped answer says so', () => {
  const choices = { prompt: 'What next?', options: [{ label: 'Show me a trap', message: '', detail: null, start: null }, { label: 'Play it', message: '', detail: null, start: null }] };
  expect(spokenChoices(choices)).toBe('What next? 1: Show me a trap. 2: Play it.');
  expect(spokenAnswer(answer('That', 'stopped'))).toBe('That. Stopped.');
});

describe('what the app says by itself is read when it is new', () => {
  const row = (id: string, ...parts: string[]): Told => ({ id, spot: null, parts });
  const why = row('why', 'All 10 are from real games.');
  const { news } = toldSince([], [why]);
  test('why a try was wrong, with its moves in words', () => {
    expect(toldSince(news, [why, row('stands', '**21.Kh1** loses the rook.')]).says).toBe('Move 21, king h1 loses the rook.');
    expect(toldSince(news, [why]).says).toBe('');
  });
  test('a count that goes on is read once', () => {
    const looking = (at: number) => [row('verdict', `Stockfish is looking at the moves, ${at} of 43.`)];
    const first = toldSince(news, looking(1));
    expect(first.says).toBe('Stockfish is looking at the moves, 1 of 43.');
    expect(toldSince(first.news, looking(2)).says).toBe('');
    expect(toldSince(first.news, [row('verdict', 'White won.'), row('move 3', 'a'), row('move 9', 'b')]).says).toBe('White won.');
  });
  test('who moved in a game between AIs, and what is noted under it', () =>
    expect(toldSince([], [{ ...row('move 1', '1.e4 The centre.'), speaker: { color: 'white', name: 'Opus', seconds: 3 }, note: 'Not a legal move' }]).says).toBe('Opus: Move 1, pawn e4 The centre. Not a legal move.'));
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
  expect(troubleText(error('unreachable'), true, false, true)).toBe('I cannot reach ChessBrain. Start it again on its computer, and this page carries on.');
  // A question can wait there since before the page was loaded again, and the server is long back.
  expect(troubleText(error('unreachable'), false, false, true)).toBe('Your question did not get through.');
  expect(troubleText(error('unreachable'), true, true, false)).toBe('You are offline. The board and Stockfish still work.');
});

test('what stands in the way of an answer is said before the question, one thing at a time', () => {
  const here = { away: false, newer: false, coach: 'ready' } as const;
  const local = { hosted: false, online: true, said: null } as const;
  expect(serverText(here, local)).toBeNull();
  expect(serverText({ ...here, coach: 'unknown' }, local)).toBeNull();
  expect(serverText({ ...here, away: true, newer: true }, local)?.text).toBe('I cannot reach ChessBrain. Start it again on its computer, and this page carries on.');
  expect(serverText({ ...here, away: true }, { ...local, online: false })?.text).toBe('You are offline. The board and Stockfish still work.');
  expect(serverText({ ...here, newer: true }, local)).toEqual({ text: 'ChessBrain was updated.', reload: true });
  expect(serverText({ ...here, coach: 'unavailable' }, local)?.text).toMatch(/not signed in. On the computer that ChessBrain runs on, open a terminal/);
  expect(serverText({ ...here, coach: 'unavailable' }, { ...local, hosted: true })?.text).not.toMatch(/terminal/);
});

test('what the talk has just said is not said twice', () => {
  const away = { away: true, newer: false, coach: 'unavailable' } as const;
  expect(serverText(away, { hosted: false, online: true, said: 'unreachable' })).toBeNull();
  expect(serverText({ ...away, away: false }, { hosted: false, online: true, said: 'signed_out' })).toBeNull();
});
