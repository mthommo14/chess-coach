import type { ReadGame } from '@/api/types';

import { factsOf, firstAnswers, isAnswered, outcomeOf, playersOf, sideOf } from './add';

const read = (changes: Partial<ReadGame> = {}) =>
  ({ white: 'Alex', black: 'example_friend', result: '1-0', event: 'Club night', date: '2026.12.20', yours: null, moves: Array.from({ length: 5 }, () => ({ uci: 'e2e4', san: 'e4' })), ...changes }) as ReadGame;

test('a pasted game says who played and how it went, and leaves out what it does not say', () => {
  expect([playersOf(read()), factsOf(read())]).toEqual(['Alex against example_friend', 'Alex won, 3 moves, Club night, 20 Dec 2026']);
  const bare = read({ white: null, black: null, result: null, event: null, date: '2026.??.??' });
  expect([playersOf(bare), factsOf(bare)]).toEqual(['A game', '3 moves']);
  expect(playersOf(read({ black: null }))).toBe('Alex against somebody');
  expect(factsOf(read({ result: '0-1', black: null, event: null, date: null }))).toBe('Black won, 3 moves');
});

test('the result is told from the side of whoever looks', () => {
  expect([outcomeOf('1-0', 'white'), outcomeOf('1-0', 'black'), outcomeOf('0-1', 'black'), outcomeOf('1/2-1/2', 'white')]).toEqual(['won', 'lost', 'won', 'drew']);
});

test('only what the game does not say has to be answered', () => {
  expect(isAnswered(firstAnswers(read({ yours: 'black' })))).toBe(true);
  expect(isAnswered(firstAnswers(read()))).toBe(false);
  expect(isAnswered({ ...firstAnswers(read({ result: null })), who: 'white' })).toBe(false);
  expect(sideOf({ who: 'black', side: 'white' })).toBe('black');
  expect(sideOf({ who: 'neither', side: 'black' })).toBe('black');
});
