import { START_FEN } from '../store/model';
import { follow, type Tried } from './track';

const E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const D5 = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const TAKES = 'rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2';
const at = (fen: string) => follow(null, fen, 'white', 640, null, false);
const next = (from: string, to: string, tried: Partial<Tried> | null = null, steps = false) =>
  follow(at(from), to, 'white', 640, tried && { fen: from, from: 'e2', to: 'e4', dragged: false, ...tried }, steps);

test('whose move it was says how it is moved', () => {
  expect(next(START_FEN, E4, { dragged: true })).toMatchObject({ way: 'drag', put: 'e4', glide: true });
  expect(next(START_FEN, E4, {})).toMatchObject({ way: 'press', put: null });
  expect(next(START_FEN, E4, null, true).way).toBe('step');
  expect(next(START_FEN, E4).way).toBe('shown');
});

test('the answer to a move is not the hand’s, and neither is a move that did not come from it', () => {
  expect(next(E4, D5, { fen: START_FEN }).way).toBe('shown');
  expect(next(START_FEN, E4, { to: 'e3' }).way).toBe('shown');
});

test('what a hand takes is gone with it, and what is taken otherwise is still drawn, and both are heard', () => {
  const taken = { from: 'e4', to: 'd5' };
  expect(next(D5, TAKES, { ...taken, dragged: true })).toMatchObject({ taken: [], takes: true });
  expect(next(D5, TAKES, taken).taken).toHaveLength(1);
});

test('another position is shown at once, and so is a board that is turned', () => {
  expect(next(START_FEN, '4k3/8/8/8/8/8/8/4K3 w - - 0 1').glide).toBe(false);
  expect(follow(at(START_FEN), E4, 'black', 640, null, false).glide).toBe(false);
  expect(follow(next(START_FEN, E4), E4, 'black', 640, null, false)).toMatchObject({ glide: false, put: null });
});
