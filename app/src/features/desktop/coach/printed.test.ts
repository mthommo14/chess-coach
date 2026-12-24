import type { BoardEvent } from '@/api/types';

import { HATCHED, movesOf, placeIn, pointIn, printedOf } from './printed';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const event = (set: Partial<BoardEvent> = {}) =>
  ({
    id: 'e', kind: 'line', fen: START, orientation: 'white', caption: 'The Italian Game', prompt: null, arrows: [], highlights: [],
    moves: [{ uci: 'e2e4', san: 'e4', note: null }, { uci: 'e7e5', san: 'e5', note: null }, { uci: 'g1f3', san: 'Nf3', note: null }],
    ...set,
  }) as unknown as BoardEvent;
const printed = (set?: Partial<BoardEvent>) => printedOf({ kind: 'event', event: event(set) });

test('a diagram shows the position a line leads to, with its last move', () => {
  expect(printed()).toMatchObject({ fen: expect.stringMatching(/^rnbqkbnr\/pppp1ppp\/8\/4p3\/4P3\/5N2\//), flip: false, last: { from: 'g1', to: 'f3' } });
  expect(printed({ orientation: 'black' }).flip).toBe(true);
});

test('a line with a point is printed at that', () => {
  expect(pointIn(event({ point: 1 }))).toBe(1);
  expect(printed({ point: 1 })).toMatchObject({ fen: expect.stringMatching(/^rnbqkbnr\/pppppppp\/8\/8\/4P3\//), last: { from: 'e2', to: 'e4' } });
});

test('arrows and squares belong to the position the coach has put up, and not to the end of a line', () => {
  const drawn = { arrows: [{ from: 'e2', to: 'e4', tone: 'better' }], highlights: ['e4'] } as unknown as Partial<BoardEvent>;
  expect(printed({ ...drawn, moves: [] })).toMatchObject({ fen: START, last: null, arrows: drawn.arrows, squares: ['e4'] });
  expect(printed(drawn)).toMatchObject({ arrows: [], squares: [] });
});

test('its moves are numbered as in a book, and each knows its position', () => {
  expect(movesOf(event()).map(({ number, san, at }) => `${at}:${number}${san}`)).toEqual(['1:1.e4', '2:e5', '3:2.Nf3']);
  const black = event({ fen: movesOf(event())[0]!.fen, moves: event().moves.slice(1) });
  expect(movesOf(black).map(({ number, san }) => `${number}${san}`)).toEqual(['1...e5', '2.Nf3']);
  expect(movesOf(event())[2]).toMatchObject({ last: { from: 'g1', to: 'f3' }, fen: printed().fen });
});

test('a move that is not legal ends the line', () => {
  expect(movesOf(event({ moves: [event().moves[0]!, { uci: 'e2e4', san: 'e4', note: null }] }))).toHaveLength(1);
});

test('a position is found in the line it comes from', () => {
  const moves = movesOf(event());
  expect(moves.map(({ fen }) => placeIn(event(), fen))).toEqual([1, 2, 3]);
  expect(placeIn(event(), START)).toBeNull();
  expect(placeIn(event({ moves: [] }), moves[0]!.fen)).toBeNull();
});

test('the hatching stays inside the dark squares', () => {
  const bands = HATCHED.split('M').slice(1);
  for (const one of bands) {
    const points = one.replace('z', '').split('L').map((point) => point.split(' ').map(Number) as [number, number]);
    const middle = [0, 1].map((axis) => points.reduce((sum, point) => sum + point[axis as 0 | 1], 0) / points.length) as [number, number];
    expect((Math.floor(middle[0]) + Math.floor(middle[1])) % 2).toBe(1);
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(Math.floor(middle[0]));
      expect(x).toBeLessThanOrEqual(Math.floor(middle[0]) + 1);
      expect(y).toBeGreaterThanOrEqual(Math.floor(middle[1]));
      expect(y).toBeLessThanOrEqual(Math.floor(middle[1]) + 1);
    }
  }
});
