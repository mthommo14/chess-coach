import { legalDestinations } from '@/features/board/pieces';

import { START_FEN } from '../store/model';
import { aheadDestinations, aheadNow, addStrokes, aimedAt, besides, drawMore, drawnOn, isNext, lonePiece, ownSquares, reachOf, sense, strokesOf, toneOf, withoutLast, type Stroke } from './hand';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const CASTLE = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';

test('a position is next only one half move on', () => {
  expect(isNext(START_FEN, AFTER_E4)).toBe(true);
  expect(isNext(AFTER_E4, AFTER_E5)).toBe(true);
  expect(isNext(START_FEN, AFTER_E5)).toBe(false);
  expect(isNext(AFTER_E5, AFTER_E4)).toBe(false);
});

test('all of your own pieces can be lifted, also those that are stuck', () => {
  expect(ownSquares(START_FEN, 'white').size).toBe(16);
  expect(ownSquares(START_FEN, 'white').has('a1')).toBe(true);
  expect(ownSquares(START_FEN, 'white').has('a8')).toBe(false);
});

test('the keyboard begins on the only piece beside the king, and has no such square with more or none', () => {
  expect(lonePiece('k7/8/8/8/8/8/4P3/7K w - - 0 1', 'white')).toBe('e2');
  expect(lonePiece('k7/8/8/8/8/8/4P3/7K w - - 0 1', 'black')).toBeNull();
  expect(lonePiece(START_FEN, 'white')).toBeNull();
});

test('where the pieces can go is asked for by position and by who asks', () => {
  expect(reachOf(AFTER_E4, null)).toEqual(legalDestinations(AFTER_E4));
  expect(reachOf(AFTER_E4, null)).toBe(reachOf(AFTER_E4, null));
  expect(reachOf(AFTER_E4, 'white')).toEqual(aheadDestinations(AFTER_E4, 'white'));
  expect(reachOf(AFTER_E5, null).has('g1')).toBe(true);
});

test('every move that is legal later could be lined up', () => {
  const ahead = aheadDestinations(AFTER_E4, 'white');
  for (const [from, squares] of legalDestinations(AFTER_E5)) for (const to of squares) expect(ahead.get(from)).toContain(to);
});

test('a move is lined up by how the piece moves, whatever is in its way', () => {
  const ahead = aheadDestinations(AFTER_E4, 'white');
  expect([...ahead.get('g1')!].sort()).toEqual(['e2', 'f3', 'h3']);
  expect(ahead.get('a1')).toContain('a8');
  expect([...ahead.get('e4')!].sort()).toEqual(['d5', 'e5', 'f5']);
  expect([...ahead.get('d2')!].sort()).toEqual(['c3', 'd3', 'd4', 'e3']);
  // Black's pawns go down the board.
  expect([...aheadDestinations(START_FEN, 'black').get('a7')!].sort()).toEqual(['a5', 'a6', 'b6']);
});

test('castling is lined up only while the right to it is there', () => {
  const black = CASTLE.replace(' w ', ' b ');
  expect(aheadDestinations(black, 'white').get('e1')).toEqual(expect.arrayContaining(['g1', 'c1']));
  expect(aheadDestinations(black.replace('KQkq', 'Kkq'), 'white').get('e1')).not.toContain('c1');
});

test('a king put on its own rook castles, and only when it may', () => {
  const legal = legalDestinations(CASTLE);
  expect(aimedAt(CASTLE, legal, 'e1', 'h1')).toBe('g1');
  expect(aimedAt(CASTLE, legal, 'e1', 'a1')).toBe('c1');
  expect(aimedAt(CASTLE, legal, 'e1', 'g1')).toBe('g1');
  expect(aimedAt(CASTLE, legal, 'e1', 'a8')).toBeNull();
  const without = CASTLE.replace('KQkq', 'kq');
  expect(aimedAt(without, legalDestinations(without), 'e1', 'h1')).toBeNull();
});

test('a move lined up waits, is played when it can be, and is dropped when it cannot', () => {
  const ahead = { fen: AFTER_E4, from: 'g1', to: 'f3' };
  expect(aheadNow(ahead, AFTER_E4)).toBe('wait');
  expect(aheadNow(ahead, AFTER_E5)).toEqual({ uci: 'g1f3' });
  expect(aheadNow({ ...ahead, from: 'a1', to: 'a8' }, AFTER_E5)).toBe('drop');
  // The player stepped back instead.
  expect(aheadNow(ahead, START_FEN)).toBe('drop');
});

test('a pawn lined up for the last rank becomes a queen', () => {
  expect(aheadNow({ fen: '7k/P7/8/8/8/8/8/K7 b - - 0 1', from: 'a7', to: 'a8' }, '8/P5k1/8/8/8/8/8/K7 w - - 1 2')).toEqual({ uci: 'a7a8q' });
});

const stroke = (from: string, to = from, tone: Stroke['tone'] = 'neutral'): Stroke => ({ from, to, tone });

test('drawing the same again takes it away, and another colour takes its place', () => {
  const [arrow, square] = [stroke('g1', 'f3'), stroke('e4')];
  const both = addStrokes(addStrokes([], [arrow]), [square]);
  expect(both).toEqual([arrow, square]);
  expect(addStrokes(both, [arrow])).toEqual([square]);
  expect(addStrokes(both, [{ ...arrow, tone: 'bad' }])).toEqual([square, { ...arrow, tone: 'bad' }]);
});

test('a loop marks what is not marked yet, and round what is marked it takes the marks away', () => {
  const loop = strokesOf({ kind: 'loop', squares: ['f7', 'g7', 'h7'] }, 'neutral');
  const both = addStrokes([stroke('g7')], loop);
  expect(both.map(({ from }) => from)).toEqual(['f7', 'g7', 'h7']);
  expect(addStrokes(both, loop)).toEqual([]);
});

test('a cross is red, and a line that means nothing leaves nothing', () => {
  expect(strokesOf({ kind: 'cross', square: 'e5', before: true }, 'neutral')).toEqual([stroke('e5', 'e5', 'bad')]);
  expect(strokesOf({ kind: 'arrow', from: 'g1', to: 'f3', tip: { x: 5.5, y: 5.5 } }, 'good')).toEqual([stroke('g1', 'f3', 'good')]);
  expect(strokesOf({ kind: 'half' }, 'neutral')).toEqual([]);
});

test('what was drawn last is taken back, all that one loop marked at once', () => {
  const first = addStrokes([], [stroke('g1', 'f3')]);
  const second = addStrokes(first, strokesOf({ kind: 'loop', squares: ['d5', 'e5'] }, 'neutral'));
  const third = addStrokes(second, strokesOf({ kind: 'loop', squares: ['d4', 'e4'] }, 'neutral'));
  expect(withoutLast(third)).toEqual(second);
  expect(withoutLast(second)).toEqual(first);
  expect(withoutLast(first)).toEqual([]);
  expect(withoutLast([])).toEqual([]);
});

test('after a question about it a new drawing begins, and an arrow from where one ended goes on with it', () => {
  const plan = [stroke('g1', 'f3'), stroke('f3', 'e5')];
  const more = (one: Stroke, asked: boolean) => drawMore({ strokes: plan, asked }, [one]);
  expect(more(stroke('a2', 'a4'), false)).toEqual([...plan, stroke('a2', 'a4')]);
  expect(more(stroke('a2', 'a4'), true)).toEqual([stroke('a2', 'a4')]);
  expect(more(stroke('e5', 'f7'), true)).toEqual([...plan, stroke('e5', 'f7')]);
  // To take one away is no new drawing.
  expect(more(stroke('f3', 'e5'), true)).toEqual([stroke('g1', 'f3')]);
});

test('the answer of the coach takes the place of what was drawn and asked about, and Stockfish by itself does not', () => {
  const strokes = [stroke('f3', 'g5'), stroke('g5', 'f7'), stroke('d5', 'd5'), stroke('c6', 'c6', 'bad')];
  const arrows = [{ from: 'f3', to: 'g5', tone: 'good' as const }, { from: 'g5', to: 'f7', tone: 'bad' as const }];
  const squares = ['d5', 'c6'];
  expect(besides({ strokes, asked: true }, arrows, squares)).toEqual([strokes[3]]);
  expect(besides({ strokes, asked: true }, arrows.map((one) => ({ ...one, quiet: true as const })), [])).toEqual(strokes);
  expect(besides({ strokes }, arrows, squares)).toEqual(strokes);
});

test('a line makes sense where a piece goes so, also one that an arrow has brought there', () => {
  const goes = sense(START_FEN, []);
  expect([goes('g1', 'f3'), goes('g1', 'g3'), goes('e2', 'e4'), goes('e7', 'e5'), goes('e4', 'e5'), goes('g1', 'g1')]).toEqual([true, false, true, true, false, false]);
  expect(sense(START_FEN, [stroke('g1', 'f3')])('f3', 'e5')).toBe(true);
});

test('the keys choose the colour', () => {
  const none = { shiftKey: false, ctrlKey: false, altKey: false };
  expect([none, { ...none, shiftKey: true }, { ...none, ctrlKey: true }, { ...none, altKey: true }].map(toneOf)).toEqual(['neutral', 'good', 'bad', 'bad']);
});

test('what was drawn goes to the coach with the position it was drawn on, the newest twenty', () => {
  const drawing = { fen: 'here', strokes: [stroke('b7', 'c6'), ...strokesOf({ kind: 'loop', squares: ['d5', 'e5'] }, 'neutral'), stroke('a8', 'a8', 'bad')] };
  expect(drawnOn(drawing, 'here')).toEqual({ arrows: [{ from: 'b7', to: 'c6' }], squares: ['d5', 'e5'], crosses: ['a8'] });
  expect(drawnOn(drawing, 'elsewhere')).toBeNull();
  expect(drawnOn({ fen: 'here', strokes: [] }, 'here')).toBeNull();
  const many = Array.from({ length: 25 }, (_, index) => stroke('a1', `${'abcdefgh'[index % 8]}${2 + Math.floor(index / 8)}`));
  expect(drawnOn({ fen: 'here', strokes: many }, 'here')!.arrows.map(({ to }) => to)).toEqual(many.slice(5).map(({ to }) => to));
});
