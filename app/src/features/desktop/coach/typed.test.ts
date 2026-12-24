import { freeBoard, START_FEN } from '../store/model';
import { engineMove, playFen, playMove, positionBoard } from '../store/play';
import type { Offer } from './offers';
import { isAboutShown, moveTyped, offerTyped, playTyped, typedMove, whyNotTyped } from './typed';

test('a move is a move however it is written', () => {
  for (const text of ['e4', ' 1. e4 ', '1.e4', 'e2e4', 'e2-e4', 'E4', 'e4!']) expect(moveTyped(START_FEN, text)).toBe('e2e4');
  for (const text of ['Nf3', 'nf3', '1.Nf3', 'g1f3']) expect(moveTyped(START_FEN, text)).toBe('g1f3');
  const castle = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  for (const text of ['O-O', '0-0', 'o-o', '4. O-O']) expect(moveTyped(castle, text)).toBe('e1g1');
  expect(moveTyped(castle, 'Bxf7+')).toBe('c4f7');
  expect(moveTyped(castle, 'Bf7')).toBe('c4f7');
  expect(moveTyped('8/P6k/8/8/8/8/8/K7 w - - 0 1', 'a8=Q')).toBe('a7a8q');
});

test('a move that says more than it has to is the same move', () => {
  for (const text of ['Ngf3', 'ngf3', 'N1f3', 'Ng1f3', 'Ng1-f3']) expect(moveTyped(START_FEN, text)).toBe('g1f3');
  expect(moveTyped(START_FEN, 'ee4')).toBe('e2e4');
  // The other knight does not go there, and a pawn that arrives has to say what it becomes.
  for (const text of ['Nbf3', 'N2f3', 'de4']) expect(moveTyped(START_FEN, text)).toBeNull();
  expect(moveTyped('8/P6k/8/8/8/8/8/K7 w - - 0 1', 'a8')).toBeNull();
});

test('a move can be said in words', () => {
  for (const text of ['I play e4', 'play e4', 'pawn to e4', 'Move my pawn to e4.', 'pawn e2 to e4']) expect(moveTyped(START_FEN, text)).toBe('e2e4');
  for (const text of ['knight f3', 'Knight to f3', 'I play my knight to f3!', 'the knight from g1 to f3']) expect(moveTyped(START_FEN, text)).toBe('g1f3');
  const castle = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  expect(moveTyped(castle, 'castle kingside')).toBe('e1g1');
  expect(moveTyped(castle, 'castle queen side')).toBeNull();
  expect(moveTyped(castle, 'bishop takes f7')).toBe('c4f7');
  for (const text of ['play', 'play e4 or d4', 'move the king', 'is knight f3 good', 'knight to f3?']) expect(moveTyped(START_FEN, text)).toBeNull();
});

test('the text box knows what a typed move is called and where it leads, before it is sent', () => {
  const board = freeBoard('b');
  expect(typedMove(board, 'knight to f3')).toEqual({ san: 'Nf3', fen: 'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1' });
  for (const text of ['', 'Nf4', 'is e4 good?']) expect(typedMove(board, text)).toBeNull();
});

/** A game against Stockfish, with White, after these moves. */
const against = (...moves: string[]) =>
  moves.reduce((board, uci, index) => (index % 2 ? engineMove(board, playFen(board), uci, 4) : playMove(board, uci, 0)), positionBoard('b', START_FEN, { opponent: 4 }));

test('a move that cannot be played in a game is answered on the spot, and is no question for the coach', () => {
  const board = against('e2e4', 'e7e5');
  expect(playTyped(board, 'e5')).toBeNull();
  expect(whyNotTyped(board, 'e5')).toBe('The pawn cannot go to e5.');
  expect(whyNotTyped(board, 'Nf6')).toBe('The knight cannot go to f6.');
  expect(whyNotTyped(board, 'knight to d5')).toBe('The knight cannot go to d5.');
  expect(whyNotTyped(board, 'O-O')).toBe('You cannot castle here.');
  expect(whyNotTyped(board, 'exd5')).toBe('The pawn cannot go to d5.');
  for (const text of ['f3f6', 'e7-e6']) expect(whyNotTyped(board, text)).toBe('That is not a move here.');
  expect(whyNotTyped(board, 'Nf9')).toBe('There is no square f9.');
  expect(whyNotTyped(board, 'e2-e0')).toBe('There is no square e0.');
  for (const text of ['why e4?', 'Nf3?', 'help', 'is e5 good', 'a']) expect(whyNotTyped(board, text)).toBeNull();
});

test('a check, a pinned piece and two pieces for one square each have their own words', () => {
  const check = against('d2d4', 'e7e6', 'g1f3', 'f8b4');
  expect(whyNotTyped(check, 'a4')).toBe('You are in check, and that does not help.');
  const pinned = against('d2d4', 'e7e6', 'g1f3', 'f8b4', 'b1c3', 'g8f6');
  expect(whyNotTyped(pinned, 'Ne4')).toBe('That would leave your king in check.');
  const two = against('g1f3', 'e7e6', 'd2d3', 'd7d6');
  expect(whyNotTyped(two, 'Nd2')).toMatch(/^Two of yours can go to d2\. Say which one, like N[bf]d2\.$/);
});

test('while Stockfish is to move, a typed move waits for it', () => {
  const board = against('e2e4');
  expect(playTyped(board, 'd4')).toBeNull();
  expect(whyNotTyped(board, 'd4')).toBe('It is Stockfish’s move. Type yours once it has moved.');
  // On a board without a game it may well be a question.
  expect(whyNotTyped(freeBoard('b'), 'e5')).toBeNull();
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

test('words on a page of the library are about the board only when they say so', () => {
  const about = (text: string, at: string | null = null) => isAboutShown({ library: at ? 'encyclopedia' : 'lessons', at }, text);
  for (const text of ['Why is this bad?', 'What happened here?', 'Go through this game with me', 'What is the plan on the board?']) expect(about(text)).toBe(true);
  for (const text of ['teach me the Alien Gambit', 'What should I practise this week?', 'games I lost with Black']) expect(about(text)).toBe(false);
  // A note that is open is what a question there is about.
  expect(about('Does it work against strong players?', 'opening/alien-gambit')).toBe(true);
});

test('an answer can be typed, when the app does something for it', () => {
  const next: Offer = { label: 'Next moment', message: 'Next moment', detail: null, start: null, act: { kind: 'go', ply: 4 } };
  const why: Offer = { label: 'Why is it bad?', message: 'Why is it bad?', detail: null, start: null };
  expect(offerTyped([why, next], ' next moment. ')).toBe(next);
  expect(offerTyped([why, next], 'why is it bad')).toBeNull();
  expect(offerTyped([why, next], 'next')).toBeNull();
  const account: Offer = { label: 'Add your account', message: 'Add your account', detail: null, start: null, open: 'you' };
  expect(offerTyped([account], 'add your account')).toBe(account);
});
