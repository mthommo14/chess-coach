import { legalDestinations } from '@/features/board/pieces';

import { START_FEN } from '../store/model';
import { aheadDestinations, aheadNow, addStroke, aimedAt, drawnOn, isNext, lonePiece, ownSquares, reachOf, toneOf, type Stroke } from './hand';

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

test('drawing the same again takes it away, and another colour takes its place', () => {
  const arrow: Stroke = { from: 'g1', to: 'f3', tone: 'neutral' };
  const square: Stroke = { from: 'e4', to: 'e4', tone: 'neutral' };
  const both = addStroke(addStroke([], arrow), square);
  expect(both).toEqual([arrow, square]);
  expect(addStroke(both, arrow)).toEqual([square]);
  expect(addStroke(both, { ...arrow, tone: 'bad' })).toEqual([square, { ...arrow, tone: 'bad' }]);
});

test('the keys choose the colour', () => {
  const none = { shiftKey: false, ctrlKey: false, altKey: false };
  expect([none, { ...none, shiftKey: true }, { ...none, ctrlKey: true }, { ...none, altKey: true }].map(toneOf)).toEqual(['neutral', 'good', 'bad', 'bad']);
});

test('what was drawn goes to the coach with the position it was drawn on, the newest twenty', () => {
  const stroke = (from: string, to: string) => ({ from, to, tone: 'neutral' as const });
  const drawing = { fen: 'here', strokes: [stroke('b7', 'c6'), stroke('d5', 'd5')] };
  expect(drawnOn(drawing, 'here')).toEqual({ arrows: [{ from: 'b7', to: 'c6' }], squares: ['d5'] });
  expect(drawnOn(drawing, 'elsewhere')).toBeNull();
  expect(drawnOn({ fen: 'here', strokes: [] }, 'here')).toBeNull();
  const many = Array.from({ length: 25 }, (_, index) => stroke('a1', `${'abcdefgh'[index % 8]}${2 + Math.floor(index / 8)}`));
  expect(drawnOn({ fen: 'here', strokes: many }, 'here')!.arrows.map(({ to }) => to)).toEqual(many.slice(5).map(({ to }) => to));
});
