import { lineIn, readMoves, sayMoves, tied, type KnownLine, type Piece } from './moves';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
/** 1.e4 c6 2.d4 d5 3.Nc3 dxe4 4.Nxe4 Nf6 5.Ng5 h6 6.Nxf7 */
const ALIEN: KnownLine = {
  start: START,
  moves: [
    ['e2e4', 'e4'], ['c7c6', 'c6'], ['d2d4', 'd4'], ['d7d5', 'd5'], ['b1c3', 'Nc3'], ['d5e4', 'dxe4'],
    ['c3e4', 'Nxe4'], ['g8f6', 'Nf6'], ['e4g5', 'Ng5'], ['h7h6', 'h6'], ['g5f7', 'Nxf7'],
  ].map(([uci, san]) => ({ uci: uci!, san: san! })),
};

const moveReader = (lines: readonly KnownLine[], at: Parameters<typeof readMoves>[2] = null) => (text: string) => readMoves([text], lines, at).pieces[0]!;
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

test('the line a question is about is the one it plays from the beginning', () => {
  const sans = (text: string) => lineIn(text)?.moves.map(({ san }) => san).join(' ') ?? null;
  expect(sans('What is the idea behind 1.e4 e5 2.Nf3 Nc6 3.Bc4?')).toBe('e4 e5 Nf3 Nc6 Bc4');
  expect(sans('After 1. e4 c6 2. d4 d5, why does White play 3.e5?')).toBe('e4 c6 d4 d5 e5');
  // One move alone, a move out of nowhere, and two lines: the board stays as it is.
  for (const text of ['Is 1.e4 good?', 'What about 14.Nd5?', '1.e4 e5 or 1.e4 c5?', 'How do I get better?']) expect(sans(text)).toBeNull();
});

test('an opening is found from the start when nothing else is known', () => {
  expect(lengths(moveReader([])('It goes 1.e4 e5 2.Nc3 Nf6 3.f4.'))).toEqual([['1.e4', 1], ['e5', 2], ['2.Nc3', 3], ['Nf6', 4], ['3.f4', 5]]);
});

test('it goes on from one piece of text to the next, as bold words are pieces of their own', () => {
  const [bold, rest] = readMoves(['6.Nxf7 ', 'Kxf7'], [ALIEN]).pieces;
  expect(lengths(bold!)).toEqual([['6.Nxf7', 11]]);
  expect(lengths(rest!)).toEqual([['Kxf7', 12]]);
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

test('a move holds on to the signs that touch it, so that no line begins with a comma', () => {
  /** The texts as they stand, with a bar between what may stand on two lines. */
  const lines = (...texts: string[]) => tied(readMoves(texts, [ALIEN], null).pieces).map((pieces) => pieces.map((piece) => (piece.kind === 'words' ? piece.text : piece.before + piece.number + piece.san + piece.after)).join('|'));
  expect(lines('First 5.Ng5, then h6 (or 5...h6). Is 6.Nxf7!? good?')).toEqual(['First |5.Ng5,| then |h6| (or |5...h6).| Is |6.Nxf7!?| good?']);
  // The sign after a bold move is in the text behind it.
  expect(lines('It is ', '5.Ng5', ', and not (', '3.Nc3', ') at all.')).toEqual(['It is ', '5.Ng5,', ' and not ', '(3.Nc3)', ' at all.']);
  // The three dots are those of the next move, and a quote begins the next paragraph.
  expect(lines('White plays 5.Ng5', '...h6 is the answer.')).toEqual(['White plays |5.Ng5', '...h6| is the answer.']);
  expect(lines('White plays 5.Ng5', '"Look" at h6')).toEqual(['White plays |5.Ng5', '"Look" at h6']);
  expect(lines('It is White\u2019s 5.Ng5\u2019s idea')).toEqual(['It is White\u2019s |5.Ng5\u2019s| idea']);
});

test('web addresses, words and squares in words are left alone', () => {
  const text = 'See https://example.org/b4 or the e4-e5 push, 3.5 pawns and page 12.';
  expect(moveReader([ALIEN])(text)).toEqual([{ kind: 'words', text }]);
});

test('moves are said in words, and squares are left alone', () => {
  expect(sayMoves('6.Nxf7 Kxf7 is forced. Then Qh5+ looks at e5.')).toBe('Move 6, knight takes f7, king takes f7 is forced. Then queen h5 with check looks at e5.');
  expect(sayMoves('After 41.Ke7 42.Nf5+ wins.')).toBe('After king e7, knight f5 with check wins.');
  expect(sayMoves('18.Qh8# mates. Not 17.Rad1, but Qg7#.')).toBe('Move 18, queen h8 mates. Not rook from a to d1, but queen g7, checkmate.');
  expect(sayMoves('Black plays 0-0.')).toBe('Black plays castles kingside.');
});

test('moves written after each other are played from where most of them can be', () => {
  const other: KnownLine = { start: START, moves: [...ALIEN.moves.slice(0, 8), { uci: 'g1f3', san: 'Nf3' }] };
  const fifth = (...texts: string[]) => readMoves(texts, [other, ALIEN]).pieces.flat().flatMap((piece) => (piece.kind === 'move' ? [piece.line.moves[8]!.san] : []));
  // Alone it is the first line it can be in. In that one there is no knight to take on f7, so with more moves it is the other.
  expect(fifth('5...h6 is slow.')).toEqual(['Nf3']);
  expect(fifth('5...h6 6.Nxf7 Kxf7')).toEqual(['Ng5', 'Ng5', 'Ng5']);
  expect(fifth('First ', '5...h6', ', then ', '6.Nxf7')).toEqual(['Ng5', 'Ng5']);
});

test('the same words lead to the same lines when more of them have come', () => {
  const lines = (text: string) => moveReader([ALIEN])(text).flatMap((piece) => (piece.kind === 'move' ? [piece.line] : []));
  const [first, second] = lines('5...h6 6.Nxf7 is played.');
  const more = lines('5...h6 6.Nxf7 is played. Then 6...Kxf7 is forced, and 30.Nf3 is about another game.');
  expect(more).toHaveLength(3);
  expect(more[0]).toBe(first);
  expect(more[1]).toBe(second);
});
