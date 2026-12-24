import { lineFrom } from '../store/line';
import { newBoard, START_FEN, type Board, type GameSubject, type PuzzlesSubject } from '../store/model';
import { gameForTwo, gameFrom, resign } from '../store/play';
import { makeThread } from '../store/threads';
import { lastMoveWords, stoppedOf } from './stopped';

const played = (board: Board, ...moves: string[]): Board => {
  const line = lineFrom(board.line.start, moves.map((uci) => ({ uci })), (index) => (index % 2 === 0 ? 'me' : 'engine'));
  return { ...board, line: { ...line, cursor: line.moves.length } };
};
const against = (...moves: string[]) => played(gameFrom('b', {}), ...moves);
const stopped = (board: Board, set = {}) => stoppedOf({ threads: [makeThread('t', 'teal', [board], set)] })[0];

test('says what Stockfish did last', () => {
  expect(lastMoveWords(against())).toBeNull();
  expect(lastMoveWords(against('e2e4', 'g8f6'))).toBe('Stockfish has just moved a knight to f6.');
  expect(lastMoveWords(against('e2e4', 'd7d5', 'b1c3', 'd5e4'))).toBe('Stockfish has just taken your pawn on e4.');
  expect(lastMoveWords(against('e2e4', 'e7e5', 'd2d4', 'f8b4'))).toBe('Stockfish has just moved a bishop to b4, and you are in check.');
  expect(lastMoveWords(against('d2d4', 'e7e5', 'c1g5', 'd8g5'))).toBe('Stockfish has just taken your bishop on g5.');
  expect(lastMoveWords(against('a2a3', 'e7e5', 'b2b3', 'd8h4'))).toBe('Stockfish has just moved its queen to h4.');
  expect(lastMoveWords(against('a2a3', 'g8f6', 'a3a4', 'g7g6', 'a4a5', 'f8g7', 'b2b3', 'e8g8'))).toBe('Stockfish has just castled.');
});

test('a pawn taken in passing did not stand where the other one went', () => {
  expect(lastMoveWords(against('a2a3', 'd7d5', 'a3a4', 'd5d4', 'e2e4', 'd4e3'))).toBe('Stockfish has just taken your pawn on e3.');
});

test('a game waits for a move until it is over', () => {
  const board = against('e2e4', 'e7e5');
  expect(stopped(board)).toMatchObject({ thread: 't', lead: 'It is your move', title: 'Against Stockfish', detail: 'Move 2. Your move', color: 'teal', flip: false });
  expect(stopped(against('e2e4'))?.lead).toBe('Your game goes on');
  expect(stopped(resign(board))).toBeUndefined();
  expect(stopped(newBoard('b', board.subject, { opponent: null }))).toBeUndefined();
  expect(stopped(played(gameForTwo('b', { turns: false }), 'e2e4'))?.lead).toBe('Black is to move');
});

test('puzzles are left as long as one of them is', () => {
  const set = (count: number, done: number) => newBoard('b', { kind: 'puzzles', id: 's', title: 'Forks', count, done, session: null, resume: null, waits: null } satisfies PuzzlesSubject);
  expect(stopped(set(10, 3))).toMatchObject({ lead: 'Seven puzzles are left', says: 'Forks: you have done 3 of 10.' });
  expect(stopped(set(10, 9))?.lead).toBe('One puzzle is left');
  expect(stopped(set(8, 0))?.lead).toBe('Eight puzzles wait for you');
  expect([set(10, 10), set(1, 0), set(0, 4)].map((board) => stopped(board))).toEqual([undefined, undefined, undefined]);
});

test('a game that was gone through half way is one to go on with, and one that was only opened is not', () => {
  const game = (moments: number[], toSee: number[]) => newBoard('b', { kind: 'game', id: 'g', outcome: 'lost', opponent: 'example_friend', endedAt: null, players: null, ready: true, moments, toSee } satisfies GameSubject);
  expect(stopped(game([4, 9, 20], [9, 20]))).toMatchObject({ lead: 'Two moments are left to look at', says: 'Lost to example_friend: you have seen 1 of 3.' });
  expect(stopped(game([4, 9], [4, 9]))).toBeUndefined();
  expect(stopped(game([4, 9], []))).toBeUndefined();
});

test('an answer that nobody has read comes before what is on the board, and the thread used last before the others', () => {
  expect(stopped(against('e2e4', 'e7e5'), { unread: true, name: 'The centre' })).toMatchObject({ lead: 'There is an answer for you', says: 'It is in "The centre".' });
  const threads = [makeThread('old', 'blue', [against('e2e4', 'e7e5')], { used: 1 }), makeThread('new', 'teal', [against('d2d4', 'd7d5')], { used: 2 }), makeThread('free', 'plum', [newBoard('c', against().subject, { line: { start: START_FEN, moves: [], cursor: 0 }, opponent: null })], { used: 3 })];
  expect(stoppedOf({ threads }).map(({ thread }) => thread)).toEqual(['new', 'old']);
});
