import { Chess } from 'chess.js';

import { mateWords } from './mate';

const after = (moves: string) => {
  const chess = new Chess();
  for (const san of moves.split(' ')) chess.move(san);
  return chess.fen();
};
const SCHOLAR = after('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#');
const BACK_RANK = '3R2k1/5ppp/8/8/8/8/8/6K1 b - - 0 1';
const SMOTHERED = '6rk/5Npp/8/8/8/8/8/6K1 b - - 0 1';
const DOUBLE = '3qkb2/3p1p2/5N2/8/8/8/8/4R1K1 b - - 0 1';
const TWO_ROOKS = '3k3R/6R1/8/8/8/8/8/6K1 b - - 0 1';
const RETI = 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Qd3 e5 dxe5 Qa5+ Bd2 Qxe5 O-O-O Nxe4 Qd8+ Kxd8 Bg5+';

test('says who guards the piece that the king cannot take', () => {
  expect(mateWords(SCHOLAR, 'beginner')).toBe('The queen on f7 is guarded by your bishop, so the king cannot take her.');
  expect(mateWords(SCHOLAR, 'new')).toBe('The queen on f7 is guarded by your bishop, so the king cannot take her. Every square beside him is taken by his own pieces or guarded by yours.');
});

test('says what shuts the king in', () => {
  expect(mateWords(BACK_RANK, null)).toBe("The rook on d8 gives check along the last row, and the king's own pieces stand in his way.");
  expect(mateWords(SMOTHERED, 'beginner')).toBe('The knight on f7 gives check, and the king is shut in by his own pieces.');
  expect(mateWords(SMOTHERED, 'new')).toMatch(/Nobody can take it\.$/);
  expect(mateWords(TWO_ROOKS, 'new')).toBe('The rook on h8 gives check, and the king has nowhere to go. You guard every square beside him.');
});

test('a strong player hears its name and no more', () => {
  expect([SCHOLAR, BACK_RANK, SMOTHERED].map((fen) => mateWords(fen, 'strong'))).toEqual(['Mate with the queen on f7.', 'A back-rank mate with the rook on d8.', 'A smothered mate with the knight on f7.']);
});

test('two pieces that give check at once', () => {
  expect(mateWords(DOUBLE, 'club')).toBe('Two pieces give check at once, and the king has nowhere to go.');
  expect(mateWords(DOUBLE, 'master')).toBe('Mate by double check.');
});

test('names the piece that guards, whichever it is', () => {
  expect(mateWords(after(`${RETI} Kc7 Bd8#`), 'club')).toBe('The bishop on d8 is guarded by your rook, so the king cannot take it.');
  expect(mateWords(after(`${RETI} Ke8 Rd8#`), 'club')).toBe('The rook on d8 is guarded by your bishop, so the king cannot take it.');
});

test('says nothing where it is no checkmate', () => {
  expect(mateWords(after('e4 e5'), 'new')).toBeNull();
  expect(mateWords('7k/5Q2/8/8/8/8/8/6K1 b - - 0 1', 'new')).toBeNull();
});
