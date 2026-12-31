import type { GameReview, PuzzleSet } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import { controlsOf } from '../board/controlTable';
import { riskOf } from '../board/play/risk';
import { lineFrom } from '../store/line';
import { freeBoard, START_FEN, type Board, type GameSubject } from '../store/model';
import { move } from '../store/moves';
import { AGAINST, playFen, warn } from '../store/play';
import { NO_STOCKFISH, stripOf } from '../store/status';
import { actOnPuzzle, setBoard, setLoaded } from '../store/subjects';
import { factsOf } from '../drive/acts';
import { pillWords, wholesOf } from './pillWords';

const GAME: GameSubject = { kind: 'game', id: 'g_1', outcome: 'lost', opponent: 'example_friend', endedAt: null, players: null, ready: true, moments: null, toSee: null };
const moves = (...uci: string[]) => lineFrom(START_FEN, uci.map((one) => ({ uci: one })), 'me');
const board = (set: Partial<Board>): Board => freeBoard('b_1', { opponent: null, ...set });

const words = (of: Board, review: GameReview | null = null) => pillWords(of, stripOf(of, { review }), controlsOf(of, factsOf(of, review, false, false, false, null)).left, { review });
/** As it is read. */
const read = (of: Board, review: GameReview | null = null) => {
  const said = words(of, review);
  return said.kind === 'move' ? `${said.number}${said.san}${said.bad ? ', bad' : ''}` : said.kind === 'words' ? said.text : said.kind;
};

test('in a game that is gone through it is the move on the board, and before the first one that it is the start', () => {
  const line = moves('e2e4', 'e7e5', 'g1f3');
  const at = (cursor: number) => board({ subject: GAME, line: { ...line, cursor } });
  expect([0, 1, 2, 3].map((cursor) => read(at(cursor)))).toEqual(['start', '1.e4', '1...e5', '2.Nf3']);
  // A game whose moves are not here has only its name.
  expect(read(board({ subject: GAME }))).toBe('example_friend');
});

test('a move that gave something away has its sign, and a mistake is wholly in the colour of its grade', () => {
  const graded = (label: string) => ({ id: 'g_1', moves: [{ label: 'Best', mark: null }, { label, mark: null }] }) as unknown as GameReview;
  const review = graded('Blunder');
  const of = board({ subject: GAME, line: { ...moves('e2e4', 'f7f6'), cursor: 2 } });
  expect(words(of, review)).toEqual({ kind: 'move', number: '1...', san: 'f6', grade: 'blunder', bad: true });
  expect(words(of, graded('Inaccuracy'))).toMatchObject({ grade: 'inaccuracy', bad: false });
  expect(words(of, graded('Miss'))).toMatchObject({ grade: 'miss', bad: true });
  expect(words(of, graded('Great'))).toMatchObject({ grade: 'great', bad: false });
  expect(words({ ...of, line: { ...of.line, cursor: 1 } }, review)).toMatchObject({ san: 'e4', grade: null, bad: false });
});

test('in a game against Stockfish it says whose turn it is, and not what the other side is called', () => {
  const against = (...uci: string[]) => {
    const line = moves(...uci);
    return freeBoard('b_1', { opponent: 4, line: { ...line, cursor: line.moves.length }, subject: { ...freeBoard('x').subject, label: AGAINST } as Board['subject'] });
  };
  expect(read(against())).toBe('Your move');
  expect(read(against('e2e4'))).toBe('Stockfish is thinking');
  expect(read(against('e2e4', 'e7e5'))).toBe('Your move');
  // Whoever has the move, there is room for both, so the buttons beside the words stay where they are.
  for (const of of [against('e2e4'), against('e2e4', 'e7e5')]) expect(words(of)).toMatchObject({ among: ['Your move', 'Stockfish is thinking'] });
  // Without Stockfish nobody is thinking.
  const waits = against('e2e4');
  expect(pillWords(waits, stripOf(waits, { down: true }), [])).toEqual({ kind: 'words', text: NO_STOCKFISH.says });
  // Scholar's mate.
  expect(read(against('e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'))).toBe('Checkmate. You won');
});

test('that a piece can be taken is said here only where the question about it is out of sight', () => {
  const line = moves('e2e4', 'h7h6', 'd1h5', 'a7a6', 'h5h6');
  const of = freeBoard('b_1', { opponent: 4, line: { ...line, cursor: 5 }, subject: { ...freeBoard('x').subject, label: AGAINST } as Board['subject'] });
  const warned = warn(of, playFen(of), riskOf(line.moves[3]!.fen, 'h5h6')!);
  const says = (asked: boolean) => pillWords(warned, stripOf(warned), [], { asked });
  expect(says(false)).toMatchObject({ text: 'Your queen on h6 can be taken' });
  expect(says(true)).toMatchObject({ text: 'Stockfish waits', among: ['Your move', 'Stockfish is thinking'] });
  expect(pillWords(of, stripOf(of), [], { asked: true })).toMatchObject({ text: 'Stockfish is thinking' });
});

test('after a wrong try in a puzzle the words are others, and the buttons beside them stay where they are', () => {
  const puzzle = { id: 'a', kind: 'tactic', fen: START_FEN, orientation: 'white', lead_in: null, fen_before_lead_in: null, themes: [], acceptable: [], solution: [{ uci: 'e2e4', san: 'e4' }] };
  const set = { id: 's', title: 'My games', count: 1, attempted: 0, puzzles: [puzzle] } as unknown as PuzzleSet;
  const asked = actOnPuzzle(setLoaded(setBoard('p', 's'), set, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
  const tried = move(asked, 'd2d4', 0);
  const weighed = (after: number) => actOnPuzzle(tried, { type: 'weighed', chances: { before: 50, best: 90, after }, now: 0 });
  const missed = actOnPuzzle(weighed(20), { type: 'taken_back' });
  const good = weighed(60);
  const again = actOnPuzzle(good, { type: 'better' });
  const all = [asked, tried, missed, good, again];
  expect(all.map((of) => read(of))).toEqual(['White to play', 'Looking at your move', 'Not that one. Your move', 'Good move', 'Find the better one']);
  const { among } = words(asked) as { among: readonly string[] };
  for (const of of [asked, tried, missed, again]) {
    expect(words(of)).toMatchObject({ among });
    expect(among).toContain(read(of));
  }
  // There the buttons are others, and need the room.
  expect(words(good)).toEqual({ kind: 'words', text: 'Good move' });
  expect(words(move(missed, 'e2e4', 0))).toEqual({ kind: 'words', text: 'Solved' });
});

test('where there is little room a sentence is left out whole, and "White" stays of "White to move"', () => {
  expect(wholesOf('White to move')).toEqual(['White', 'to move']);
  expect(wholesOf('Black to play')).toEqual(['Black', 'to play']);
  expect(wholesOf('Not that one. Your move')).toEqual(['Not that one.', 'Your move']);
  expect(wholesOf('Your move again. The game went 1.e4')).toEqual(['Your move again.', 'The game went 1.e4']);
});

test('what the coach shows and what is only tried are said, also where there are steps', () => {
  const line = moves('e2e4', 'e7e5');
  const of = board({ subject: GAME, line: { ...line, cursor: 2 } });
  expect(read({ ...of, trial: { line: { ...moves('d2d4'), cursor: 1 }, before: null, retryOf: null, judged: null, find: null, lead: 0 } })).toBe('Just trying. Nothing here counts.');
  expect(read({ ...of, retry: 1 })).toBe('Your move again. The game went 1.e4');
});
