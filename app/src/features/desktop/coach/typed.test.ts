import { freeBoard, START_FEN } from '../store/model';
import { positionBoard } from '../store/play';
import type { Offer } from './offers';
import { moveTyped, offerTyped, playTyped } from './typed';

test('a move is a move however it is written', () => {
  for (const text of ['e4', ' 1. e4 ', '1.e4', 'e2e4', 'e2-e4', 'E4', 'e4!']) expect(moveTyped(START_FEN, text)).toBe('e2e4');
  for (const text of ['Nf3', 'nf3', '1.Nf3', 'g1f3']) expect(moveTyped(START_FEN, text)).toBe('g1f3');
  const castle = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  for (const text of ['O-O', '0-0', 'o-o', '4. O-O']) expect(moveTyped(castle, text)).toBe('e1g1');
  expect(moveTyped(castle, 'Bxf7+')).toBe('c4f7');
  expect(moveTyped(castle, 'Bf7')).toBe('c4f7');
  expect(moveTyped('8/P6k/8/8/8/8/8/K7 w - - 0 1', 'a8=Q')).toBe('a7a8q');
});

test('words, questions and moves that cannot be played are none', () => {
  for (const text of ['', 'e5', 'Nf3?', 'why e4', 'e4 or d4', 'next', 'Ke2', '12']) expect(moveTyped(START_FEN, text)).toBeNull();
});

test('a pawn and a bishop are told apart by the capital', () => {
  const both = '4k3/8/8/8/2p5/1P3B2/8/4K3 w - - 0 1';
  expect(moveTyped(both, 'bxc4')).toBe('b3c4');
  // Here both could go to c4, and only the capital says which.
  const twice = '4k3/8/8/8/2p5/1P6/4B3/4K3 w - - 0 1';
  expect(moveTyped(twice, 'Bxc4')).toBe('e2c4');
  expect(moveTyped(twice, 'bxc4')).toBe('b3c4');
});

test('it is only played where the board waits for a move', () => {
  expect(playTyped(freeBoard('b'), 'e4')).toBe('e2e4');
  expect(playTyped(positionBoard('b', START_FEN), 'e4')).toBe('e2e4');
  const theirs = freeBoard('b', { side: 'black' });
  expect(playTyped(theirs, 'e4')).toBeNull();
});

test('an answer can be typed, when the app does something for it', () => {
  const next: Offer = { label: 'Next moment', message: 'Next moment', detail: null, start: null, act: { kind: 'go', ply: 4 } };
  const why: Offer = { label: 'Why is it bad?', message: 'Why is it bad?', detail: null, start: null };
  expect(offerTyped([why, next], ' next moment. ')).toBe(next);
  expect(offerTyped([why, next], 'why is it bad')).toBeNull();
  expect(offerTyped([why, next], 'next')).toBeNull();
});
