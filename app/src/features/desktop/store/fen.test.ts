import { fenIn, withoutFen } from './fen';

const FEN = 'r1bq1rk1/1p1nbppp/p3pn2/2p5/P1pP4/2N2NP1/1PQ1PPBP/R1B2RK1 w - - 0 10';

test('a position is found in the middle of words, and the words without it', () => {
  expect(fenIn(`${FEN} candidate moves with lines, no hand-holding`)).toBe(FEN);
  expect(fenIn(`What about ${FEN}?`)).toBe(FEN);
  expect(withoutFen(`${FEN} candidate moves with lines, no hand-holding`)).toBe('candidate moves with lines, no hand-holding');
  expect(withoutFen(`White to move: ${FEN}`)).toBe('White to move');
  expect(withoutFen(FEN)).toBe('');
});

test('one that is cut short is filled in', () => {
  expect(fenIn('Is 4k3/8/8/8/8/8/4P3/4K3 b won?')).toBe('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1');
  expect(fenIn('Is 4k3/8/8/8/8/8/4P3/4K3 won?')).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
});

test('it never has a castling without a king and a rook at home', () => expect(fenIn('Is 4k3/8/8/8/8/8/4P3/4K3 w KQkq - 0 1 won?')).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'));

test('what cannot be a position is words', () => {
  // White could take the king, and has nine pawns.
  for (const fen of ['4k3/8/8/8/8/8/4R3/4K3 w - - 0 1', '4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 1']) expect(fenIn(`What about ${fen}?`)).toBeNull();
  for (const text of ['How do I win?', '8/8/8/8/8/8/8/8 w - - 0 1', '1/2/3/4/5/6/7/8', 'see https://example.org/a/b/c/d/e/f/g/h']) expect(fenIn(text)).toBeNull();
  expect(withoutFen('4 against 3, and/or 2')).toBe('4 against 3, and/or 2');
});
