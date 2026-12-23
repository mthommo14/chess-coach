import { START_FEN } from '../../store/model';
import { typedMove } from './typed';

const uci = (fen: string, words: string) => {
  const typed = typedMove(fen, words);
  return typed && 'uci' in typed ? typed.uci : typed;
};

test.each([['Nf3', 'g1f3'], ['nf3', 'g1f3'], ['e4', 'e2e4'], ['E4', 'e2e4'], ['e2e4', 'e2e4'], ['1. e4', 'e2e4'], ['1.Nf3!', 'g1f3'], [' d4 ', 'd2d4']])('%s', (words, move) => expect(uci(START_FEN, words)).toBe(move));

test('castling with letters and with noughts', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  expect(uci(fen, 'O-O')).toBe('e1g1');
  expect(uci(fen, '0-0-0')).toBe('e1c1');
  expect(uci(fen, 'o-o')).toBe('e1g1');
});

test('taking, with the sign or without', () => {
  const fen = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  expect(uci(fen, 'exd5')).toBe('e4d5');
  expect(uci(fen, 'ed5')).toBe('e4d5');
});

test('a small b is the pawn when it can be, and the bishop when it cannot', () => {
  expect(uci('4k3/8/8/8/3B4/2p5/1P6/4K3 w - - 0 1', 'bxc3')).toBe('b2c3');
  expect(uci('4k3/8/8/8/3B4/2p5/8/4K3 w - - 0 1', 'bxc3')).toBe('d4c3');
});

test('a pawn becomes a queen unless something else is said', () => {
  const fen = '8/4P3/8/8/8/k7/8/4K3 w - - 0 1';
  expect(uci(fen, 'e8')).toBe('e7e8q');
  expect(uci(fen, 'e8=N')).toBe('e7e8n');
});

test('what reads as a move and is none says so', () => {
  expect(uci(START_FEN, 'Nf6')).toEqual({ says: 'That is not a move here.' });
  expect(uci('4k3/8/8/8/8/8/3r4/3K3R w - - 0 1', 'Rh8')).toEqual({ says: 'You are in check, and that does not help.' });
  expect(uci('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1', 'Nd2')).toEqual({ says: 'Two pieces can go to d2. Type Nbd2 or Nfd2.' });
});

test.each(['Why Nf3?', 'Nf3?', 'hello', 'e4 e5', '', 'a4 good idea', '12'])('"%s" is for the coach', (words) => expect(typedMove(START_FEN, words)).toBeNull());
