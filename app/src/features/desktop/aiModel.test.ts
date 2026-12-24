import type { AiGameSummary } from '@/api/types';

import { called, endingWords, leading, outcomeOf, pauseWords } from './aiModel';

const side = (id: string, name: string) => ({ id, name, accuracy: null, labels: {}, refused: 0 });
const A = side('claude-a', 'Opus 5.6');
const B = side('claude-b', 'Opus 5.5');
const YOU = side('you', 'You');
const step = (number: number) => side(`stockfish-${number}`, `Stockfish, step ${number}`);
const over = (white: typeof A, black: typeof A, result: AiGameSummary['result']) => outcomeOf({ white, black, result } as AiGameSummary);

test('Stockfish has its step in the middle of a sentence', () => {
  expect(leading('Stockfish, step 3')).toBe('Stockfish at step 3');
  expect(called({ white: A, black: step(3) } as AiGameSummary, 'black')).toBe('Stockfish at step 3');
  expect(called({ white: A, black: A } as AiGameSummary, 'black')).toBe('Black');
});

test('who beat whom', () => {
  expect(over(A, B, '1-0')).toBe('Opus 5.6 beat Opus 5.5');
  expect(over(A, B, '0-1')).toBe('Opus 5.5 beat Opus 5.6');
  expect(over(step(8), A, '0-1')).toBe('Opus 5.6 beat Stockfish, step 8');
  expect(over(step(9), step(10), '0-1')).toBe('Stockfish at step 10 beat step 9');
  expect(over(A, YOU, '1-0')).toBe('Opus 5.6 beat you');
  expect(over(YOU, A, '1-0')).toBe('You beat Opus 5.6');
});

test('a draw, an AI against itself, and a game that was ended', () => {
  expect(over(A, YOU, '1/2-1/2')).toBe('Opus 5.6 drew with you');
  expect(over(A, A, '0-1')).toBe('Black won, Opus 5.6 against itself');
  expect(over(A, A, '1/2-1/2')).toBe('Opus 5.6 drew with itself');
  expect(over(A, B, '*')).toBeNull();
  expect(over(A, B, null)).toBeNull();
});

test('how it ended and why it waits', () => {
  expect(endingWords({ ended_by: 'checkmate' })).toBe('Checkmate');
  expect(endingWords({ ended_by: 'fifty moves' })).toBe('Fifty moves without a capture or a pawn move');
  expect(endingWords({ ended_by: null })).toBeNull();
  expect(pauseWords({ why: 'asked', message: 'x' })).toBe('Paused. Go on when you like.');
  expect(pauseWords({ why: 'trouble', message: 'Claude did not answer.' })).toBe('Claude did not answer.');
  expect(pauseWords({ why: 'restarted', message: 'x' })).toMatch(/^ChessBrain was closed/);
  expect(pauseWords(null)).toBe('Paused. Go on when you like.');
});
