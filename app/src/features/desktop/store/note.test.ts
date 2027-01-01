import type { Note, NoteBoard } from '@/api/types';

import { sentenceFor } from '../board/plies';
import { go } from './line';
import { move } from './moves';
import { boardNames } from './names';
import { contextOf, stripOf } from './status';
import { noteBoards } from './subjects';

const board = (set: Partial<NoteBoard>): NoteBoard => ({ start_fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', moves: [], orientation: 'white', verdict: null, answer: null, as_good: [], name: null, question: null, text: '', ...set });
const boards = (...all: readonly Partial<NoteBoard>[]) => {
  let id = 0;
  return noteBoards(() => `b${(id += 1)}`, { id: 'tactics/back-rank', title: 'Back-rank mates', boards: all.map(board) } as Pick<Note, 'id' | 'title' | 'boards'>);
};
const MATE = { uci: 'a1a8', san: 'Ra8#' };
const EN_PASSANT = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2';

test('the verdict of a note stands where Stockfish would, and its words under the board', () => {
  const [one] = boards({ start_fen: EN_PASSANT, verdict: 'exd6 is allowed', text: 'Black has just played d7-d5.' });
  expect(stripOf(one!)).toMatchObject({ left: 'White to move', side: 'white', right: { says: 'exd6 is allowed' } });
  expect(sentenceFor(one!)).toBe('Black has just played d7-d5.');
});

test('a board with an answer asks first, and says nothing that gives it away', () => {
  const [asks] = boards({ answer: MATE, question: 'Move your rook to the last row.', text: 'Checkmate, you win!' });
  expect(stripOf(asks!)).toMatchObject({ left: 'Your move', right: null });
  expect(sentenceFor(asks!)).toBe('Move your rook to the last row.');
  const wrong = move(asks!, 'a1a7', 0);
  expect(wrong.line.moves).toHaveLength(0);
  expect(stripOf(wrong)).toMatchObject({ left: 'Not that one. Your move', right: null });
  expect(sentenceFor(boards({ answer: MATE, text: 'Checkmate, you win!' })[0]!)).toBe('Find the best move.');
  expect(stripOf(move(asks!, 'a1a8', 0))).toMatchObject({ left: 'Checkmate' });
});

test('with the answer come the moves that follow it, to step through', () => {
  const [asks] = boards({ start_fen: 'r3k3/8/8/3N4/8/8/7P/4K3 w - - 0 1', answer: { uci: 'd5c7', san: 'Nc7+' }, moves: [{ uci: 'd5c7', san: 'Nc7+' }, { uci: 'e8d7', san: 'Kd7' }, { uci: 'c7a8', san: 'Nxa8' }] });
  expect(asks!.line.moves).toHaveLength(0);
  const found = move(asks!, 'd5c7', 0);
  expect(found.line.moves.map((one) => one.san)).toEqual(['Nc7+', 'Kd7', 'Nxa8']);
  expect(found.line.cursor).toBe(1);
  expect(stripOf(found).left).toBe('That is the move');
  expect(stripOf(go(found, 3)).left).toBe('Black to move');
  expect(contextOf(found)).toBe('Back-rank mates, 1.Nc7+');
});

test('another mate is as right as the one of the note, and the words are not about a move that was not played', () => {
  const double = { start_fen: '3qkb2/3p1p2/8/8/4N3/8/8/4R1K1 w - - 0 1', answer: { uci: 'e4f6', san: 'Nf6#' }, as_good: [{ uci: 'e4d6', san: 'Nd6#' }], text: 'The knight gives check from f6.' };
  const found = move(boards(double)[0]!, 'e4d6', 0);
  expect(found.line.moves.map((one) => one.san)).toEqual(['Nd6#']);
  expect(stripOf(found)).toMatchObject({ left: 'Checkmate' });
  expect(sentenceFor(found)).toBe('Nd6# is just as good. This note has Nf6#.');
  expect(move(boards(double)[0]!, 'e4c5', 0).line.moves).toHaveLength(0);
});

test('a tab says what tells its board from the others, and never the answer', () => {
  const names = boardNames(
    boards(
      { text: 'The classical line.', verdict: 'About equal' },
      { text: "The Advance Variation, today's main battleground.", verdict: 'About equal' },
      { text: 'The same pawns, but the last move was something else, so it is too late.', verdict: 'exd6 is not allowed' },
      { text: 'The queen goes, and the last two pieces mate.', answer: MATE },
      { text: 'Black goes 1...Ke7 and takes the opposition of the kings', verdict: null },
    ),
  );
  expect(names).toEqual(['The classical line', 'The Advance Variation', 'exd6 is not allowed', 'A move to find', 'Back-rank mates']);
  expect(boardNames(boards({ text: 'The classical line.' }))).toEqual(['Back-rank mates']);
});

test('an opening is shown where it has come to, and its own moves are how it begins', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const moves = [{ uci: 'e2e4', san: 'e4' }, { uci: 'e7e5', san: 'e5' }, { uci: 'b1c3', san: 'Nc3' }];
  const note = { id: 'openings/vienna', title: 'The Vienna Game', boards: [board({ start_fen: START, moves, text: 'The Vienna Game' }), board({ start_fen: START, moves, text: 'The wild "Frankenstein-Dracula" line, where Black gives a rook.' })] };
  const [first, second] = noteBoards(() => 'b', note as Pick<Note, 'id' | 'title' | 'boards'>);
  expect(first!.line.cursor).toBe(3);
  expect([first!.name, second!.name]).toEqual(['How it begins', 'Frankenstein-Dracula']);
  expect(boards({ start_fen: START, moves })[0]!.line.cursor).toBe(0);
});
