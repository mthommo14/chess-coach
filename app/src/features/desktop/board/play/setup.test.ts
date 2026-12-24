import { START_FEN } from '../../store/model';
import { allows, EMPTY, endOf, fenOf, FULL, possible, problemOf, put, readSetup, setupFrom, shift, toggle, type Setup } from './setup';

const KINGS: Setup = put(put(EMPTY, 'e1', 'wK'), 'e8', 'bK');

test('the pieces at home are the start of a game', () => {
  expect(fenOf(FULL)).toBe(START_FEN);
  expect(problemOf(FULL)).toBeNull();
  expect(fenOf(EMPTY)).toBe('8/8/8/8/8/8/8/8 w - - 0 1');
});

test('a position comes back as it was', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R b Kq - 0 1';
  expect(fenOf(setupFrom(fen))).toBe(fen);
});

test('a position is read from what was pasted, and nothing else is', () => {
  expect(fenOf(readSetup('  4k3/8/8/8/8/8/8/4K2R   w K - 3 40 ')!)).toBe('4k3/8/8/8/8/8/8/4K2R w K - 0 1');
  expect(readSetup('4k3/8/8/8/8/8/8/4K3')).toEqual(KINGS);
  expect(readSetup('8/8/8/8/8/8/6p1/8 b')).toEqual({ pieces: { g2: 'bP' }, turn: 'black', lost: [] });
  expect(['', '1. e4 e5', '4k3/8/8/8/8/8/4K3 w - - 0 1', '4k3/8/8/8/8/8/8/4K4 w - - 0 1', '4k3/8/8/8/8/8/8/4K3 x'].map(readSetup)).toEqual([null, null, null, null, null]);
});

test('a second king is the first one moved', () => expect(put(KINGS, 'g1', 'wK').pieces).toEqual({ g1: 'wK', e8: 'bK' }));

test('a piece goes to another square, takes what is there, or leaves the board', () => {
  const one = put(put(KINGS, 'a1', 'wR'), 'a8', 'bR');
  expect(shift(one, 'a1', 'a8').pieces).toEqual({ e1: 'wK', e8: 'bK', a8: 'wR' });
  expect(shift(one, 'a1', null).pieces).toEqual({ e1: 'wK', e8: 'bK', a8: 'bR' });
  expect(shift(one, 'c3', 'c4')).toBe(one);
});

test('castling is there only with the king and the rook at home', () => {
  expect(possible(KINGS)).toEqual([]);
  const rook = put(KINGS, 'h1', 'wR');
  expect(possible(rook)).toEqual(['K']);
  expect(fenOf(rook)).toContain(' K ');
  expect(fenOf(toggle(rook, 'K'))).toContain(' w - ');
  expect(allows(toggle(toggle(rook, 'K'), 'K'), 'K')).toBe(true);
  expect(possible(shift(rook, 'e1', 'f1'))).toEqual([]);
});

describe('what is wrong with it', () => {
  const pawns = (count: number) => Array.from({ length: count }, (_, index) => `${'abcdefgh'[index % 8]}${index < 8 ? 2 : 3}`).reduce((setup, square) => put(setup, square, 'wP'), KINGS);
  const CHECKED = 'Black is in check, so Black has to be the one to move.';
  test.each([
    ['nothing on it', EMPTY, 'Each side needs a king.'],
    ['one king', put(EMPTY, 'e1', 'wK'), 'Black needs a king.'],
    ['a pawn at the edge', put(KINGS, 'a8', 'wP'), 'A pawn cannot stand on the first or the last row.'],
    ['nine pawns', pawns(9), 'White has more than eight pawns.'],
    ['the wrong side to move', put(KINGS, 'e5', 'wR'), CHECKED],
    ['kings side by side', put(KINGS, 'e2', 'bK'), CHECKED],
  ])('%s', (_, setup, says) => expect(problemOf(setup)).toBe(says));
  test('the right side to move', () => expect(problemOf({ ...put(KINGS, 'e5', 'wR'), turn: 'black' })).toBeNull());
  test('eight pawns are fine', () => expect(problemOf(pawns(8))).toBeNull());
});

test('a position can be over', () => {
  expect(endOf(KINGS)).toBe('Neither side can win this.');
  expect(endOf(FULL)).toBeNull();
  expect(endOf(setupFrom('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1'))).toBe('This is checkmate.');
  expect(endOf(setupFrom('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'))).toBe('This is stalemate.');
});
