import { Chess } from 'chess.js';

import { confirmed, riskOf, riskWords } from './risk';

const after = (...moves: string[]) => {
  const chess = new Chess();
  for (const move of moves) chess.move(move);
  return chess.fen();
};
const words = (fen: string, uci: string) => {
  const risk = riskOf(fen, uci);
  return risk && riskWords(risk);
};

test('a rook put where a bishop takes it', () => {
  expect(words(after('a4', 'e5'), 'a1a3')).toBe('Your rook on a3 can be taken by the bishop on f8.');
});

test('a queen that takes a guarded pawn, and one that is only out early', () => {
  expect(words(after('e4', 'e5', 'Qh5', 'Nc6'), 'h5h7')).toBe('Your queen on h7 can be taken by the rook on h8.');
  expect(words(after('e4', 'e5', 'Qh5', 'Nc6'), 'h5e5')).toBe('Your queen on e5 can be taken by the knight on c6.');
  expect(words(after('e4', 'e5'), 'd1h5')).toBeNull();
});

test('a piece that was attacked and is left where it stands', () => {
  expect(words(after('e4', 'Nf6', 'e5'), 'a7a6')).toBe('Your knight on f6 can be taken by the pawn on e5.');
  expect(words(after('e4', 'Nf6', 'e5'), 'f6d5')).toBeNull();
});

test('nothing is said for less than a piece', () => {
  // A pawn for nothing.
  expect(words(after('e4', 'd5'), 'a2a3')).toBeNull();
  // A knight for a bishop.
  expect(words('6k1/8/8/8/5b2/8/3P4/3N2K1 w - - 0 1', 'd1e3')).toBeNull();
});

test('a swap is not a loss', () => {
  expect(words(after('e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'), 'b5c6')).toBeNull();
});

test('a pinned piece takes nothing', () => {
  // The rook on e1 pins the knight, so the bishop stands well on d5.
  expect(words('4k3/4n3/8/8/8/1B6/8/4R1K1 w - - 0 1', 'b3d5')).toBeNull();
  // Without the pin it is lost.
  expect(words('4k3/4n3/8/8/8/1B6/8/3R2K1 w - - 0 1', 'b3f7')).toBe('Your bishop on f7 can be taken by the king on e8.');
});

test('when every move loses a piece there is nothing to take back for', () => {
  // The knight on c2 gives check and attacks the rook.
  expect(words('4k3/8/8/8/8/8/2n5/R3K3 w - - 0 1', 'e1e2')).toBeNull();
});

test('mate ends the game, whatever stands to be taken', () => {
  expect(words('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8')).toBeNull();
});

test('Stockfish has the last word, and says what takes', () => {
  const fen = after('a4', 'e5', 'Ra3');
  const risk = riskOf(after('a4', 'e5'), 'a1a3')!;
  expect(confirmed(risk, fen, 'f8a3')).toEqual(risk);
  expect(confirmed(risk, fen, 'd7d5')).toBeNull();
});
