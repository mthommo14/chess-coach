import type { AiGame, AiGameRow } from '@/api/types';

import { choose, finishedRow, lastWords, leadGame, leadOf, openRow, overWords, planOf, pointsText, sidesNow, sinceText, standingsOf, standingWords, tookText } from './words';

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
  expect(finishedRow(game({ status: 'reviewing', result: '1-0', ended_by: 'checkmate' })).detail).toBe('Checkmate. 34 moves, and Stockfish is looking at them.');
  const over = game({ status: 'done', result: '1-0', ended_by: 'checkmate', turning_move: '28.Nxc4' });
  expect(finishedRow(over)).toEqual({ title: 'Opus 5.6 beat Opus 5.5', detail: 'Checkmate. 34 moves, and it turned on 28.Nxc4.' });
  expect(overWords({ ...over, white: { ...over.white, accuracy: 92.4 }, black: { ...over.black, accuracy: 94.5 } })).toBe('Checkmate. 34 moves, and it turned on 28.Nxc4. Accuracy: 92 for White, 95 for Black.');
  expect(overWords(over)).toBe('Checkmate. 34 moves, and it turned on 28.Nxc4.');
  expect(finishedRow(game({ status: 'done', result: '*', ended_by: 'stopped', plies: 1 }))).toEqual({ title: 'Opus 5.6 against Opus 5.5', detail: 'Ended early. 1 move.' });
  expect(openRow(game({ status: 'paused' }))).toEqual({ title: 'Opus 5.6 against Opus 5.5', detail: 'At move 34', end: 'Paused' });
  expect(openRow(game({ status: 'your_move', plies: 0, white: YOU }))).toMatchObject({ detail: 'Not begun', end: 'Your move' });
});

test('nobody can have both sides', () => {
  expect(choose({ white: 'you', black: 'claude-b' }, 'black', 'you')).toEqual({ white: 'claude-b', black: 'you' });
  expect(choose({ white: 'claude-a', black: 'you' }, 'white', 'you')).toEqual({ white: 'you', black: 'claude-a' });
  expect(choose({ white: 'claude-a', black: 'claude-b' }, 'black', 'claude-a')).toEqual({ white: 'claude-a', black: 'claude-a' });
});

test('what a game takes is said before it starts', () => {
  const plan = (white: string, black: string, effort = 'medium', games: AiGameRow[] = []) => planOf({ white, black }, effort, games, 60);
  expect(plan('claude-a', 'stockfish-3')).toEqual({ on: 'server', note: 'A game takes 10 to 60 minutes. It uses your Claude plan.' });
  expect(plan('you', 'claude-a')).toEqual({ on: 'server', note: 'It uses your Claude plan for as long as you play.' });
  expect(plan('stockfish-1', 'stockfish-2').note).not.toContain('Claude');
  expect(plan('stockfish-1', 'you').on).toBe('board');

  const took = (minutes: number, set: Partial<AiGameRow> = {}) => game({ status: 'done', result: '1-0', effort: 'medium', minutes, ...set });
  // One against Stockfish, one that was ended and one that thought longer are not like it.
  const played = [took(3, { black: STOCKFISH }), took(1, { result: '*' }), took(9.1), took(14.6), took(40, { effort: 'high' }), took(7)];
  expect(plan('claude-a', 'claude-b', 'medium', played).note).toBe('The last 3 like it took 7 to 15 minutes, and none takes more than 60. It uses your Claude plan.');
  expect(plan('claude-a', 'claude-b', 'high', played).note).toBe('A game takes 10 to 60 minutes. It uses your Claude plan, and more of it the longer they think.');
});

describe('who leads', () => {
  const [a, b] = [side('claude-a', 'Opus 5.6'), side('claude-b', 'Opus 5.5')];

  test('a point for a win and a half for a draw, over all games that came to an end', () => {
    const games = [
      game({ result: '1-0', white: { ...a, accuracy: 90 }, black: { ...b, accuracy: 80 } }),
      game({ result: '0-1', white: { ...b, accuracy: 90 }, black: { ...a, accuracy: 96 } }),
      game({ result: '1/2-1/2', white: STOCKFISH, black: b }),
      game({ result: '*' }),
      game({ result: '1-0', white: a, black: a }),
      game(),
    ];
    expect(standingsOf(games)).toEqual([
      { id: 'claude-a', name: 'Opus 5.6', games: 2, won: 2, drew: 0, lost: 0, points: 2, accuracy: 93 },
      { id: 'stockfish-3', name: 'Stockfish, step 3', games: 1, won: 0, drew: 1, lost: 0, points: 0.5, accuracy: null },
      { id: 'claude-b', name: 'Opus 5.5', games: 3, won: 0, drew: 1, lost: 2, points: 0.5, accuracy: 85 },
    ]);
    expect(standingsOf([])).toEqual([]);
  });

  test('halves are written as at a tournament, and a few games prove nothing', () => {
    expect([0, 0.5, 2, 2.5].map(pointsText)).toEqual(['0', '½', '2', '2½']);
    expect(standingWords([{ games: 5 }, { games: 30 }])).toContain('do not show who is stronger');
    expect(standingWords([{ games: 20 }, { games: 30 }])).not.toContain('stronger');
  });
});

describe('the game that goes on', () => {
  const move = (san: string, said = '', seconds: number | null = 4) => ({ san, said, seconds }) as AiGame['moves'][number];
  const live = { white: side('claude-a', 'Opus 5.6'), black: STOCKFISH, start_fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', thinking: { color: 'black', since: '2026-12-24T10:00:00Z' } } as const;

  test('each side has its last move, why it was played, and the time it has been thinking', () => {
    const [black, white] = sidesNow({ ...live, moves: [move('e4'), move('e5', '', 0), move('Nf3', 'It attacks the pawn.', 19)] });
    expect(black).toEqual({ color: 'black', name: 'Stockfish, step 3', talks: false, since: '2026-12-24T10:00:00Z', last: { number: '1...', san: 'e5', said: '', seconds: 0 } });
    expect(white).toEqual({ color: 'white', name: 'Opus 5.6', talks: true, since: null, last: { number: '2.', san: 'Nf3', said: 'It attacks the pawn.', seconds: 19 } });
  });

  test('from a position in which Black is to move the numbers are those of the game', () => {
    const [black, white] = sidesNow({ ...live, start_fen: '4k3/8/8/8/8/8/8/4K3 b - - 0 30', moves: [move('Kd7'), move('Kd2'), move('Kd6')] });
    expect([black.last!.number, white.last!.number]).toEqual(['31...', '31.']);
    expect(sidesNow({ ...live, moves: [] }).map(({ last }) => last)).toEqual([null, null]);
  });

  test('times', () => {
    const since = '2026-12-24T10:00:00Z';
    expect([-3, 9, 83].map((seconds) => sinceText(since, Date.parse(since) + seconds * 1000))).toEqual(['0:00', '0:09', '1:23']);
    expect([null, 0.1, 18.8, 75].map(tookText)).toEqual([null, 'at once', '19 s', '1:15']);
  });
});
