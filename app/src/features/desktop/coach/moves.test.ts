import { moveReader, spokenMove, type KnownLine, type Piece } from './moves';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
/** 1.e4 c6 2.d4 d5 3.Nc3 dxe4 4.Nxe4 Nf6 5.Ng5 h6 6.Nxf7 */
const ALIEN: KnownLine = {
  start: START,
  moves: [
    ['e2e4', 'e4'], ['c7c6', 'c6'], ['d2d4', 'd4'], ['d7d5', 'd5'], ['b1c3', 'Nc3'], ['d5e4', 'dxe4'],
    ['c3e4', 'Nxe4'], ['g8f6', 'Nf6'], ['e4g5', 'Ng5'], ['h7h6', 'h6'], ['g5f7', 'Nxf7'],
  ].map(([uci, san]) => ({ uci: uci!, san: san! })),
};

const lengths = (pieces: readonly Piece[]) => pieces.flatMap((piece) => (piece.kind === 'move' ? [[piece.number + piece.san, piece.line.moves.length]] : []));
const whole = (pieces: readonly Piece[]) => pieces.map((piece) => (piece.kind === 'words' ? piece.text : piece.number + piece.san)).join('');

test('a numbered move is found at its own place in the line', () => {
  const text = '5.Ng5 and White waits. After 5...h6 the knight takes on f7: 6.Nxf7.';
  const pieces = moveReader([ALIEN])(text);
  expect(lengths(pieces)).toEqual([['5.Ng5', 9], ['5...h6', 10], ['6.Nxf7', 11]]);
  expect(whole(pieces)).toBe(text);
});

test('moves that follow each other go on from one another, off the line as well', () => {
  const pieces = moveReader([ALIEN])('Then 6.Nxf7 Kxf7 7.Nf3 Bg4, and 8.Ne5+ is a fork. If 7...g6 instead, White is fine.');
  expect(lengths(pieces)).toEqual([['6.Nxf7', 11], ['Kxf7', 12], ['7.Nf3', 13], ['Bg4', 14], ['8.Ne5+', 15], ['7...g6', 14]]);
});

test('an opening is found from the start when nothing else is known', () => {
  expect(lengths(moveReader([])('It goes 1.e4 e5 2.Nc3 Nf6 3.f4.'))).toEqual([['1.e4', 1], ['e5', 2], ['2.Nc3', 3], ['Nf6', 4], ['3.f4', 5]]);
});

test('it goes on from one piece of text to the next, as bold words are pieces of their own', () => {
  const read = moveReader([ALIEN]);
  expect(lengths(read('6.Nxf7 '))).toEqual([['6.Nxf7', 11]]);
  expect(lengths(read('Kxf7'))).toEqual([['Kxf7', 12]]);
});

test('a square is not a move', () => {
  const read = moveReader([ALIEN], { line: ALIEN, length: 11 });
  expect(lengths(read('The knight on e4 looks at f6 and g5, and the pawn on d4 is safe.'))).toEqual([]);
  expect(lengths(read('Black may play g5 here.'))).toEqual([['g5', 12]]);
});

test('a move that is not legal where it says it is stays words', () => {
  expect(lengths(moveReader([ALIEN])('6.Qxh8 is not possible, and 30.Nf3 is about another game.'))).toEqual([]);
  expect(lengths(moveReader([ALIEN], { line: ALIEN, length: 0 })('Qh5 does nothing yet.'))).toEqual([]);
});

test('without a number it is about the board, and then about the line', () => {
  const read = moveReader([ALIEN], { line: ALIEN, length: 11 });
  expect(lengths(read('Only Kxf7 is legal.'))).toEqual([['Kxf7', 12]]);
  expect(lengths(read('Nxf7 gave a knight.'))).toEqual([['Nxf7', 11]]);
});

test('other ways to write it', () => {
  expect(lengths(moveReader([ALIEN])('First 3. Nc3 dxe4, later 5\u2026h6 and ...h6'))).toEqual([['3.Nc3', 5], ['dxe4', 6], ['5\u2026h6', 10], ['...h6', 10]]);
  expect(whole(moveReader([ALIEN])('Was 6.Nxf7!? sound?'))).toBe('Was 6.Nxf7!? sound?');
  const castles: KnownLine = { start: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 20', moves: [] };
  expect(lengths(moveReader([castles])('20.0-0-0 0-0'))).toEqual([['20.0-0-0', 1], ['0-0', 2]]);
});

test('web addresses, words and squares in words are left alone', () => {
  const text = 'See https://example.org/b4 or the e4-e5 push, 3.5 pawns and page 12.';
  expect(moveReader([ALIEN])(text)).toEqual([{ kind: 'words', text }]);
});

test('a move is said in words', () => {
  expect(['Nxf7', 'e4', 'exd5', 'Qh5+', 'O-O', '0-0-0', 'e8=Q#', 'Nbd2', 'R1xe2'].map(spokenMove)).toEqual([
    'knight takes f7', 'e4', 'e takes d5', 'queen h5, check', 'castles short', 'castles long', 'e8 becomes a queen, checkmate', 'knight b d2', 'rook 1 takes e2',
  ]);
});
