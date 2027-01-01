import { lineFrom } from '../store/line';
import { START_FEN, type Board, type PlaySubject } from '../store/model';
import { gameForTwo, gameFrom, resign } from '../store/play';
import { endOfPlay } from './ended';

const played = (board: Board, moves: readonly string[], start = START_FEN): Board => {
  const line = lineFrom(start, moves.map((uci) => ({ uci })), 'me');
  return { ...board, line: { ...line, cursor: line.moves.length } };
};
const set = (board: Board, more: Partial<PlaySubject>): Board => ({ ...board, subject: { ...(board.subject as PlaySubject), ...more } });
const against = (color: 'white' | 'black' = 'white') => gameFrom('b', { color });
const two = () => gameForTwo('b', { turns: false });
/** White's time is up. */
const LATE = { clock: { base: 1, add: 0, white: 0, black: 1000, since: null } };

const FOOLS = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
const OPENED = ['e2e4', 'e7e5', 'g1f3'];
const SHUFFLED = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];

test('a game that goes on has not ended', () => {
  expect(endOfPlay(played(against(), OPENED), null)).toBeNull();
  // Alone on a board nobody wins or loses.
  expect(endOfPlay({ ...played(against(), FOOLS), opponent: null }, null)).toBeNull();
});

test('a checkmate, with why it is one for who gave it', () => {
  expect(endOfPlay(played(against(), FOOLS), null)).toBe('Stockfish won by checkmate at move 2.');
  const mine = played(against('black'), FOOLS);
  expect(endOfPlay(mine, null)).toBe('You won by checkmate at move 2. The queen on h4 gives check, and the king has nowhere to go.');
  expect(endOfPlay(mine, 'strong')).toBe('You won by checkmate at move 2. Mate with the queen on h4.');
  expect(endOfPlay(mine, 'new')).toMatch(/^Checkmate at move 2, and the game is yours\. The queen on h4 gives check/);
  expect(endOfPlay(played(two(), FOOLS), null)).toBe('Black won by checkmate at move 2.');
});

test('somebody gave up', () => {
  expect(endOfPlay(resign(played(against(), OPENED)), null)).toBe('You gave up at move 2.');
  expect(endOfPlay(resign(played(two(), OPENED)), null)).toBe('Black gave up at move 2, so White won.');
});

test('the time was up', () => {
  expect(endOfPlay(set(played(against(), OPENED), LATE), null)).toBe('Your time was up at move 2, so Stockfish won.');
  expect(endOfPlay(set(played(against('black'), OPENED), LATE), null)).toBe("Stockfish's time was up at move 2, so you won.");
  expect(endOfPlay(set(played(two(), OPENED), LATE), null)).toBe("White's time was up at move 2, so Black won.");
  const bare = set(played(against(), [], '4k3/8/8/8/8/8/4P3/4K3 w - - 0 31'), LATE);
  expect(endOfPlay(bare, null)).toBe('A draw at move 31. Your time was up, and Stockfish has too little left to win with.');
});

test('the first queen', () => {
  const last = played(set(against(), { goal: 'queen' }), ['a7a8q'], '7k/P7/8/8/8/8/8/K7 w - - 0 20');
  expect(endOfPlay(last, null)).toBe('You got the first queen at move 20, so you won.');
  expect(endOfPlay({ ...last, side: 'black' }, null)).toBe('Stockfish got the first queen at move 20, so it won.');
  expect(endOfPlay(set(played(two(), ['a7a8q'], '7k/P7/8/8/8/8/8/K7 w - - 0 20'), { goal: 'queen' }), null)).toBe('White got the first queen at move 20, so White won.');
  // Any pawn on the last row ends it, and it may have become something else.
  const knight = played(set(against(), { goal: 'queen' }), ['a7a8n'], '7k/P7/8/8/8/8/8/K7 w - - 0 20');
  expect(endOfPlay(knight, null)).toBe('Your pawn was the first on the last row at move 20, so you won.');
  expect(endOfPlay({ ...knight, side: 'black' }, null)).toBe("Stockfish's pawn was the first on the last row at move 20, so it won.");
});

test('a draw says why it is one', () => {
  expect(endOfPlay(played(against(), SHUFFLED), null)).toBe('A draw at move 4. The same position was on the board three times.');
  const stale = ['f7g6'];
  const cornered = '7k/5Q2/8/8/8/8/8/K7 w - - 0 40';
  expect(endOfPlay(played(against(), stale, cornered), null)).toBe('A draw at move 40. It is stalemate: Stockfish is not in check and has no move.');
  expect(endOfPlay(played(against('black'), stale, cornered), null)).toBe('A draw at move 40. It is stalemate: you are not in check and have no move.');
  expect(endOfPlay(played(two(), stale, cornered), null)).toBe('A draw at move 40. It is stalemate: Black is not in check and has no move.');
  expect(endOfPlay(played(against(), ['a1b1'], '7k/8/8/8/8/8/8/K7 w - - 0 60'), null)).toBe('A draw at move 60. Neither side has enough left to give checkmate.');
  expect(endOfPlay(played(against(), ['a1b1'], '7k/7r/8/8/8/8/8/K6R w - - 99 90'), null)).toBe('A draw at move 90. For fifty moves nothing was taken and no pawn was moved.');
});
