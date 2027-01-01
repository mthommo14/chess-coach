import { setApart } from '../board/play/kept';
import { scoreFor } from '../format';
import { lineFrom } from '../store/line';
import { START_FEN, type Board, type PlaySubject } from '../store/model';
import { gameFrom, resign } from '../store/play';
import { costsOf, costWords } from './cost';

const MOVES = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6', 'd2d4', 'e5d4'].map((uci) => ({ uci }));
const play = (side: 'white' | 'black', moves = MOVES, start = START_FEN): Board => ({ ...gameFrom('b', { color: side, level: 3, fen: start }), line: lineFrom(start, moves, 'me') });
/** White's chance after every move, in percent. */
const scores = (...chances: readonly number[]) => chances.map(scoreFor);
/** White gives away 20 with 3.Bc4 and 30 with 5.d4, Black 15 with 2...Nc6. */
const WENT = scores(52, 52, 50, 65, 45, 45, 44, 44, 14, 14);

describe('the moves that cost the most', () => {
  test('are the own ones of the player, the worst first', () => {
    expect(costsOf(resign(play('white')), WENT, null)).toEqual([
      { move: '5.d4', before: 44, after: 14 },
      { move: '3.Bc4', before: 65, after: 45 },
    ]);
    expect(costsOf(resign(play('black')), WENT, null)).toEqual([{ move: '2...Nc6', before: 50, after: 35 }]);
  });

  test('are only known once every position was looked at, and the game is over and long enough', () => {
    expect(costsOf(resign(play('white')), [...WENT.slice(0, -1), null], null)).toBeNull();
    expect(costsOf(play('white'), WENT, null)).toBeNull();
    expect(costsOf(resign(play('white', MOVES.slice(0, 8))), WENT.slice(0, 8), null)).toBeNull();
  });

  test('can be the first one of a game that began in the middle of another', () => {
    const before = lineFrom(START_FEN, MOVES.slice(0, 2), 'me').moves[1]!.fen;
    const game = resign(play('white', [{ uci: 'd1h5' }, ...MOVES.slice(3, 4), ...['f1c4', 'g7g6', 'h5f3', 'g8f6', 'd2d3', 'f8g7', 'g1e2', 'd7d6'].map((uci) => ({ uci }))], before));
    const went = scores(40, 40, 40, 40, 40, 40, 40, 40, 40, 40);
    // Until that position was looked at nobody knows what the first move did.
    expect(costsOf(game, went, null)).toBeNull();
    expect(costsOf(game, went, scoreFor(55))).toEqual([{ move: '2.Qh5', before: 55, after: 40 }]);
  });

  test('are never the good move of a puzzle that led to the game, also where the game hangs beside the next one', () => {
    const from = (moves: typeof MOVES): readonly Board[] => {
      const game = resign(play('white', moves));
      const led: Board = { ...game, subject: { ...(game.subject as PlaySubject), lead: 1 } };
      return [led, setApart(led)!];
    };
    const level = (moves: number) => scores(...Array<number>(moves).fill(20));
    for (const game of from([...MOVES, { uci: 'c3d4' }])) expect(costsOf(game, level(11), null)).toEqual([]);
    // It does not count towards a game that is long enough either.
    for (const game of from(MOVES)) expect(costsOf(game, level(10), null)).toBeNull();
  });
});

test('they are said with the numbers of the bar, and without any to somebody who is new', () => {
  const costs = [{ move: '5.d4', before: 44, after: 14 }, { move: '3.Bc4', before: 65, after: 45 }];
  expect(costWords(costs, { numbers: true })).toBe('Stockfish took a quick look. Of your moves, 5.d4 cost the most: it took you from 44% to 14%. After that came 3.Bc4, from 65% to 45%.');
  expect(costWords([...costs, { move: '7.a3', before: 30, after: 18 }], { numbers: true })).toMatch(/After that came 3\.Bc4, from 65% to 45%, and 7\.a3, from 30% to 18%\.$/);
  expect(costWords(costs, { numbers: false })).toBe('Stockfish took a quick look. Of your moves, 5.d4 cost the most. After that came 3.Bc4.');
  expect(costWords([], { numbers: true })).toBe('Stockfish took a quick look: none of your moves gave much away.');
});
