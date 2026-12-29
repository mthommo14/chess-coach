import { gamesIn, gamesWords, whereItStops } from './pasted';

const ONE = '[White "Alex"]\n[Black "Sam"]\n[Result "0-1"]\n\n1. f3 {[%clk 0:05:00]} e5\n2. g4 Qh4# 0-1';
const TWO = '[White "Sam"]\n[Black "Alex"]\n\n1. d4 d5 *';

test('the games of an export are taken apart, and one game stays whole', () => {
  expect(gamesIn(`${ONE}\r\n\r\n${TWO}\n`)).toEqual([ONE, TWO]);
  expect(gamesIn(ONE)).toEqual([ONE]);
  expect(gamesIn('1. e4 e5 1-0\n\n1. d4 d5 *')).toEqual(['1. e4 e5 1-0', '1. d4 d5 *']);
  // Another line for the same moves is no other game.
  expect(gamesIn('1. e4 e5\n1... c5')).toHaveLength(1);
});

test('it is said how many there were, and what became of them', () => {
  expect(gamesWords(1, 1, 1)).toBeNull();
  expect(gamesWords(3, 3, 3)).toBe('3 games, each on a board of its own.');
  expect(gamesWords(40, 40, 6)).toBe('The first 6 of 40 games are on boards of their own.');
  expect(gamesWords(3, 2, 2)).toBe('2 of 3 games are on boards of their own. 1 game could not be read.');
  expect(gamesWords(2, 1, 1)).toBe('1 of 2 games is on the board. 1 game could not be read.');
});

test('the second game is not taken for more moves of the first', () => {
  expect(whereItStops(`${TWO}\n\n[White "Alex"]\n\n1. e4 e5 2. Ke3`)).toBe('I can read it up to 1...e5. 2.Ke3 is not a move there.');
  expect(whereItStops(`${ONE}\n\n${TWO}`)).toBeNull();
});

test('a pasted game with a move that cannot be played says where it stops', () => {
  expect(whereItStops('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Bxf9 d5')).toBe('I can read it up to 3...Nf6. 4.Bxf9 is not a move there.');
  expect(whereItStops('[White "Alex"]\n[Black "Sam"]\n\n1. e4 {best} e5 (1... c5 2. Nf3 (2. c3)) 2. Ke3?? *')).toBe('I can read it up to 1...e5. 2.Ke3 is not a move there.');
  expect(whereItStops('[FEN "8/8/4k3/8/8/4K3/4P3/8 w - - 0 1"]\n\n1. Kd4 Kd6 2. e5')).toBe('I can read it up to 1...Kd6. 2.e5 is not a move there.');
});

test('a position that cannot be so says why, also where a game begins from it', () => {
  const fen = '4k3/8/8/8/8/8/4R3/4K3 w - - 0 1';
  for (const text of [fen, `${ONE}\n\n[White "Alex"]\n[FEN "${fen}"]\n\n1. Rxe8 *`]) expect(whereItStops(text)).toBe('Black is in check, so Black has to be the one to move.');
});

test('a whole game, and a text that is none, have no such place', () => {
  for (const text of ['1. e4 e5 2. Nf3 1-0', 'What about my last game?', '8/8/4k3/8 w', '']) expect(whereItStops(text)).toBeNull();
});
