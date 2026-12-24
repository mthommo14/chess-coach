import type { AiGameRow } from '@/api/types';

import { choose, finishedRow, lastWords, leadGame, leadOf, openRow, planOf } from './words';

const side = (id: string, name: string) => ({ id, name, accuracy: null, labels: {}, refused: 0 });
const game = (set: Partial<AiGameRow> = {}) =>
  ({ id: 'g', status: 'playing', white: side('claude-a', 'Opus 5.6'), black: side('claude-b', 'Opus 5.5'), pause: null, result: null, ended_by: null, reviewed: 0, plies: 67, turning_move: null, ...set }) as AiGameRow;
const YOU = side('you', 'You');
const STOCKFISH = side('stockfish-3', 'Stockfish, step 3');

test('the page is about the game that is played, then about one that waits', () => {
  const [done, paused, playing] = [game({ status: 'done' }), game({ status: 'paused' }), game()];
  expect(leadGame([done, paused, playing])).toBe(playing);
  expect(leadGame([done, paused])).toBe(paused);
  expect(leadGame([done])).toBeNull();
  expect(leadGame([])).toBeNull();
});

describe('the lead', () => {
  test('says who is winning, by name, and who cannot see it', () => {
    expect(leadOf(game(), 700)).toEqual({ lead: 'Opus 5.6 is winning.', about: 'Move 34 against Opus 5.5. They cannot see Stockfish. You can.' });
    expect(leadOf(game(), -700)).toEqual({ lead: 'Opus 5.5 is winning.', about: 'Move 34 against Opus 5.6. They cannot see Stockfish. You can.' });
    expect(leadOf(game(), 0)).toEqual({ lead: 'It is level after 34 moves.', about: 'Opus 5.6 against Opus 5.5. They cannot see Stockfish. You can.' });
  });
  test('without an opinion it says who plays', () => {
    expect(leadOf(game(), null).lead).toBe('Opus 5.6 is playing Opus 5.5.');
    expect(leadOf(game({ plies: 0 }), 20)).toEqual({ lead: 'Opus 5.6 is playing Opus 5.5.', about: 'Nobody has moved yet. They cannot see Stockfish. You can.' });
    expect(leadOf(game({ white: STOCKFISH, black: STOCKFISH }), null)).toEqual({ lead: 'Stockfish at step 3 is playing itself.', about: 'Move 34.' });
  });
  test('against Stockfish only the model is blind', () => expect(leadOf(game({ black: STOCKFISH }), -700)).toEqual({ lead: 'Stockfish at step 3 is winning.', about: 'Move 34 against Opus 5.6. Opus 5.6 cannot see the evaluation. You can.' }));
  test('in a game of the player it never says how they stand', () => {
    expect(leadOf(game({ white: YOU, status: 'your_move' }), 700)).toEqual({ lead: 'It is your move.', about: 'Move 34. You have White.' });
    expect(leadOf(game({ black: YOU }), 700)).toEqual({ lead: 'Opus 5.6 is thinking.', about: 'Move 34. You have Black.' });
  });
  test('a game that waits says why', () => {
    expect(leadOf(game({ status: 'paused', pause: { why: 'trouble', message: 'Claude did not answer.' } }), 0)).toEqual({ lead: 'A game waits at move 34.', about: 'Opus 5.6 against Opus 5.5. Claude did not answer.' });
    expect(leadOf(game({ status: 'paused', plies: 0 }), null).lead).toBe('A game has yet to begin.');
  });
  test('while Stockfish looks at it', () => {
    expect(leadOf(game({ status: 'reviewing', result: '1-0', reviewed: 12 }), null)).toEqual({ lead: 'Opus 5.6 beat Opus 5.5.', about: 'Stockfish is looking at the moves, 12 of 67.' });
    expect(leadOf(game({ status: 'reviewing', result: '*' }), null).lead).toBe('Opus 5.6 against Opus 5.5 has ended.');
  });
  test('with nothing going on it is about the last one', () => {
    expect(lastWords(game({ result: '0-1', turning_move: '34.g3' }))).toBe('Last time Opus 5.5 beat Opus 5.6. It turned on 34.g3.');
    expect(lastWords(game({ result: '1-0', white: YOU }))).toBe('Last time you beat Opus 5.5.');
    expect(lastWords(undefined)).toMatch(/^Claude models, Stockfish, or you/);
  });
});

test('the rows', () => {
  expect(finishedRow(game({ status: 'reviewing', result: '1-0', ended_by: 'checkmate' })).detail).toBe('Checkmate. Stockfish is looking at it.');
  expect(finishedRow(game({ status: 'done', result: '1-0', ended_by: 'checkmate', turning_move: '28.Nxc4' }))).toEqual({ title: 'Opus 5.6 beat Opus 5.5', detail: 'Checkmate. It turned on 28.Nxc4.', end: '34 moves' });
  expect(finishedRow(game({ result: '*', ended_by: 'stopped', plies: 1 }))).toEqual({ title: 'Opus 5.6 against Opus 5.5', detail: 'Ended early.', end: '1 move' });
  expect(openRow(game({ status: 'paused' }))).toEqual({ title: 'Opus 5.6 against Opus 5.5', detail: 'At move 34', end: 'Paused' });
  expect(openRow(game({ status: 'your_move', plies: 0, white: YOU }))).toMatchObject({ detail: 'Not begun', end: 'Your move' });
});

test('nobody can have both sides', () => {
  expect(choose({ white: 'you', black: 'claude-b' }, 'black', 'you')).toEqual({ white: 'claude-b', black: 'you' });
  expect(choose({ white: 'claude-a', black: 'you' }, 'white', 'you')).toEqual({ white: 'you', black: 'claude-a' });
  expect(choose({ white: 'claude-a', black: 'claude-b' }, 'black', 'claude-a')).toEqual({ white: 'claude-a', black: 'claude-a' });
});

test('what a game takes is said before it starts', () => {
  expect(planOf({ white: 'claude-a', black: 'stockfish-3' })).toMatchObject({ on: 'server', note: expect.stringContaining('uses your Claude plan') });
  expect(planOf({ white: 'you', black: 'claude-a' })).toMatchObject({ on: 'server', note: expect.stringContaining('Claude plan') });
  expect(planOf({ white: 'stockfish-1', black: 'stockfish-2' }).note).not.toContain('Claude');
  expect(planOf({ white: 'stockfish-1', black: 'you' }).on).toBe('board');
});
