import { Chess } from 'chess.js';

import { START_FEN } from '../../store/model';
import { allows, EMPTY, endOf, fenOf, FULL, positionIn, possible, problemIn, problemOf, put, readSetup, setupFrom, shift, toggle, type Setup } from './setup';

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
  expect(readSetup('8/8/8/8/8/8/6p1/8 b')).toEqual({ pieces: { g2: 'bP' }, turn: 'black', lost: [], passed: null });
  expect(['', '1. e4 e5', '4k3/8/8/8/8/8/4K3 w - - 0 1', '4k3/8/8/8/8/8/8/4K4 w - - 0 1', '4k3/8/8/8/8/8/8/4K3 x'].map(readSetup)).toEqual([null, null, null, null, null]);
});

describe('a pawn that has just gone two squares', () => {
  const fen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 1';
  const typed = readSetup(fen)!;
  const passing = (setup: Setup) => fenOf(setup).split(' ')[3];
  test('can be taken by the one beside it', () => {
    expect(fenOf(typed)).toBe(fen);
    expect(passing(readSetup('4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 1')!)).toBe('e3');
    expect(new Chess(fenOf(typed)).move('exf6').san).toBe('exf6');
  });
  test('only by who is to move, and only while both stand there', () => {
    const turned: Setup = { ...typed, turn: 'black' };
    expect(passing(turned)).toBe('-');
    expect(problemOf(typed)).toBeNull();
    expect(problemOf(turned)).toBeNull();
    expect([shift(typed, 'f5', 'f4'), shift(typed, 'e5', 'e4'), put(typed, 'f6', 'bN'), put(typed, 'f7', 'bB')].map(passing)).toEqual(['-', '-', '-', '-']);
    expect(passing(shift(shift(typed, 'f5', 'f4'), 'f4', 'f5'))).toBe('f6');
  });
  test('not when that leaves the king in check', () => expect(passing(readSetup('4r2k/8/8/4Pp2/8/8/8/4K3 w - f6 0 1')!)).toBe('-'));
  test('and nothing else that stands in its place counts', () =>
    expect(['f', 'f5', 'f66', 'd3', 'a6', '-', ''].map((square) => passing(readSetup(fen.replace('f6', square))!))).toEqual(Array(7).fill('-')));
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
  const TOUCHING = 'The two kings cannot stand beside each other.';
  test.each([
    ['nothing on it', EMPTY, 'Each side needs a king.'],
    ['one king', put(EMPTY, 'e1', 'wK'), 'Black needs a king.'],
    ['a pawn at the edge', put(KINGS, 'a8', 'wP'), 'A pawn cannot stand on the first or the last row.'],
    ['nine pawns', pawns(9), 'White has more than eight pawns.'],
    ['the wrong side to move', put(KINGS, 'e5', 'wR'), CHECKED],
    ['kings side by side', put(KINGS, 'd2', 'bK'), TOUCHING],
    ['kings side by side, whoever is to move', { ...put(KINGS, 'd2', 'bK'), turn: 'black' }, TOUCHING],
    ['both kings in check', put(put(KINGS, 'a8', 'wR'), 'a1', 'bR'), 'Both kings are in check, and only one can be.'],
    ['two kings of one side', readSetup('4k3/8/8/8/8/8/8/K6K')!, 'White has more than one king.'],
    ['a third queen beside eight pawns', ['a4', 'b4', 'c4'].reduce((setup, square) => put(setup, square, 'wQ'), pawns(8)), 'White has too many pieces. Each extra one costs a pawn.'],
  ] satisfies [string, Setup, string][])('%s', (_, setup, says) => expect(problemOf(setup)).toBe(says));
  test('the right side to move', () => expect(problemOf({ ...put(KINGS, 'e5', 'wR'), turn: 'black' })).toBeNull());
  test('eight pawns are fine', () => expect(problemOf(pawns(8))).toBeNull());
  test('a new queen for a pawn is fine', () => expect(problemOf(put(put(pawns(7), 'a5', 'wQ'), 'h3', 'wQ'))).toBeNull());
});

describe('a position from somewhere else', () => {
  const TAKES_THE_KING = '4k3/8/8/8/8/8/4R3/4K3 w - - 0 1';
  test('comes as it is, with the number of its moves', () => {
    for (const fen of [START_FEN, 'r3k2r/8/8/8/8/8/8/R3K2R b Kq - 3 40', 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3']) expect(positionIn(` ${fen}\n`)).toBe(fen);
    expect(positionIn('4k3/8/8/8/8/8/4P3/4K3 b')).toBe('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1');
  });
  test('without the castling that it says and does not have', () => {
    expect(positionIn('4k3/8/8/8/8/8/4P3/4K3 w KQkq - 5 9')).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 5 9');
    expect(positionIn('4k2r/8/8/8/8/8/8/R4K2 w KQkq - 0 1')).toBe('4k2r/8/8/8/8/8/8/R4K2 w k - 0 1');
  });
  test('not when it cannot be so, and then it is said why', () => {
    expect([TAKES_THE_KING, '4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 1'].map(positionIn)).toEqual([null, null]);
    expect(problemIn(TAKES_THE_KING)).toBe('Black is in check, so Black has to be the one to move.');
  });
  test('and any other text is none', () => {
    for (const text of ['', '1. e4 e5', 'Is e4 good?', `${START_FEN} is that good?`]) expect([positionIn(text), problemIn(text)]).toEqual([null, null]);
  });
});

test('a position can be over', () => {
  expect(endOf(KINGS)).toBe('Neither side can win this.');
  expect(endOf(FULL)).toBeNull();
  expect(endOf(setupFrom('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1'))).toBe('This is checkmate.');
  expect(endOf(setupFrom('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'))).toBe('This is stalemate.');
});
