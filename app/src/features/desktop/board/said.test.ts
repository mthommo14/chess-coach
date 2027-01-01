import type { Puzzle, PuzzleSet, Walk, WalkReply } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import { makeShow, startShow } from '../store/layers';
import { step } from '../store/line';
import { freeBoard, START_FEN, type Board } from '../store/model';
import { move } from '../store/moves';
import { hinted } from '../store/play';
import { stripOf } from '../store/status';
import { actOnPuzzle, noteBoards, setBoard, setLoaded } from '../store/subjects';
import { walkBoard, walkHelped, walkMove, walkStep, walkTried } from '../store/walk';
import { piecesOf, saidOn } from './said';

const FORK = (fixtures as unknown as Puzzle[]).find((one) => one.id === 'mine:143211223344:21:missed_chance')!; // Ne7+ Kh8 Nxc8
const SET = { id: 's1', title: 'My games', count: 1, attempted: 0, puzzles: [FORK] } as unknown as PuzzleSet;
const said = (board: Board) => {
  const { news, asks } = saidOn(board, stripOf(board));
  return [news, asks].filter(Boolean).join(' ');
};

describe('a puzzle', () => {
  const begun = actOnPuzzle(setLoaded(setBoard('p', 's1'), SET, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
  const weighed = (after: number) => actOnPuzzle(actOnPuzzle(begun, { type: 'move', uci: 'a2a3', now: 1, weigh: true }), { type: 'weighed', chances: { before: 52, best: 86, after }, now: 1 });
  const wrong = actOnPuzzle(begun, { type: 'move', uci: 'a2a3', now: 1 });

  test('begins with the move that led to it, whose turn it is and what is asked', () => expect(said(begun)).toMatch(/^Puzzle 1\. Black, .+\. White to play( and win)?\.$/));
  test('says of a wrong try only that', () => expect(said(wrong)).toBe('Not that one. Your move.'));
  test('says a move of the player while it is looked at, and then that it was good', () => {
    expect(said(actOnPuzzle(begun, { type: 'move', uci: 'a2a3', now: 1, weigh: true }))).toBe('White, pawn a3.');
    expect(said(weighed(60))).toBe('White, pawn a3. Good move.');
    // Nor does the puzzle begin again when the move is taken back for a better one.
    expect(said(actOnPuzzle(weighed(60), { type: 'better' }))).toMatch(/^Black, .+\. Find the better one\.$/);
  });
  test('names the piece that a clue marks', () => expect(said(actOnPuzzle(begun, { type: 'hint' }))).toMatch(/ Hint: the white knight on [a-h][1-8]\.$/));
  test('says only the move while the answer is on its way, and in the end how it went', () => {
    const first = actOnPuzzle(begun, { type: 'move', uci: FORK.solution[0]!.uci, now: 1 });
    expect(said(first)).toBe('White, knight e7, check.');
    const second = actOnPuzzle(first, { type: 'auto_move_played', now: 2 });
    expect(said(second)).toBe('Black, king h8. Right. Your move.');
    expect(said(actOnPuzzle(second, { type: 'move', uci: FORK.solution[2]!.uci, now: 3 }))).toBe('White, knight takes c8. Solved.');
  });
});

test('the right move of a lesson is said when it is made, and then that it goes on', () => {
  const board = { kind: 'find_move', fen: START_FEN, orientation: 'white', moves: [], arrows: [], highlights: [], answers: [{ uci: 'g1f3', san: 'Nf3' }], prompt: 'Move your knight.' };
  const lesson = { id: 'w', title: 'The knight', how: 'together', part: '1', parts: [], step: 1, steps: 1, status: 'going', says: '', choices: null, board } as unknown as Walk;
  const asked = walkStep(walkBoard('b', lesson), lesson, { plays: true });
  const looking = move(asked, 'g1f3', 0);
  expect([said(asked), said(looking)]).toEqual(['', 'White, knight f3.']);
  const right = { result: 'right', says: '', line: [], arrows: [], highlights: [], tries: 1, choices: null } as unknown as WalkReply;
  const answered = walkTried(looking, 'g1f3', right);
  expect(saidOn(answered, stripOf(answered))).toEqual({ news: 'White, knight f3.', asks: 'Go on when you like.' });
});

test('a lesson that begins to play says each move, and that it stands at the start only to who went back there', () => {
  const board = { id: 'e', kind: 'line', fen: START_FEN, orientation: 'white', moves: [{ uci: 'e2e4', san: 'e4', note: null }], arrows: [], highlights: [], answers: [], prompt: null };
  const lesson = { id: 'w', title: 'The pawn', how: 'watch', part: '1', parts: [], step: 1, steps: 1, status: 'going', says: '', choices: null, board } as unknown as Walk;
  const begins = walkStep(walkBoard('b', lesson), lesson, { plays: true });
  const played = walkMove(begins);
  expect([said(begins), said(played)]).toEqual(['', 'White, pawn e4.']);
  expect(said(step(played, -1))).toBe('Before the first move.');
});

test('a clue of a lesson names the piece that it marks, and with the second square where that goes', () => {
  const board = { id: 'e', kind: 'find_move', fen: START_FEN, orientation: 'white', moves: [], arrows: [], highlights: [], answers: [{ uci: 'e2e4', san: 'e4' }], prompt: 'Move your pawn.' };
  const lesson = { id: 'w', title: 'The pawn', how: 'together', part: '1', parts: [], step: 1, steps: 1, status: 'going', says: '', choices: null, board } as unknown as Walk;
  const asked = walkStep(walkBoard('b', lesson), lesson, { plays: true });
  const clue = (...highlights: readonly string[]) => walkHelped(asked, { result: 'clue', says: '', line: [], arrows: [], highlights, tries: 0, choices: null });
  expect([said(clue('e2')), said(clue('e2', 'e4'))]).toEqual(['Hint: the pawn on e2.', 'Hint: the pawn on e2 to e4.']);
});

test('a hint on a board without a game names the piece as well', () => {
  expect(said(hinted(freeBoard('b'), START_FEN, 'e2e4'))).toBe('Hint: the pawn on e2.');
});

test('that a move mates is said once', () => {
  const [asks] = noteBoards(() => 'b1', { id: 'n', title: 'Back-rank mates', boards: [{ start_fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', moves: [], orientation: 'white', verdict: null, answer: { uci: 'a1a8', san: 'Ra8#' }, name: null, question: null, text: '' }] });
  expect(said(move(asks!, 'a1a8', 0))).toBe('White, rook a8, checkmate.');
});

test('what the coach shows is not taken for a move of the game', () => {
  const steps = [{ uci: 'g1f3', san: 'Nf3' }, { uci: 'g8f6', san: 'Nf6' }].map((move) => ({ ...move, cp: null, says: null, attacks: [] }));
  const show = makeShow({ kind: 'line', title: 'Knight out', start: START_FEN, steps, until: 1 }, true);
  expect(said(startShow(freeBoard('b'), { ...show, at: 0 }))).toBe('The coach is showing you.');
  expect(said(startShow(freeBoard('b'), { ...show, at: 1 }))).toBe('The coach is showing you: White, knight f3.');
  // Once it stands still the move comes first, and then what is asked.
  expect(said(startShow(freeBoard('b'), { ...show, at: 1, playing: false }))).toBe('White, knight f3. Here is the point. Play on?');
});

test('where the pieces are, side by side', () => {
  expect(piecesOf('k7/8/8/3p4/4P3/8/8/6RK w - - 0 1')).toBe('White: king h1, rook g1, pawn e4. Black: king a8, pawn d5.');
  expect(piecesOf(START_FEN)).toMatch(/rooks a1 and h1, bishops c1 and f1, knights b1 and g1, pawns a2, b2, c2, .+ and h2\. Black: king e8/);
});

test('a move of a game is said with its mark, and a hint on a move that is tried again names the piece', () => {
  const game = { ...freeBoard('b'), subject: { kind: 'game', id: 'g1' } } as unknown as Board;
  const played = { ...game, line: move(freeBoard('b'), 'e2e4', 0).line };
  expect(saidOn(played, stripOf(played), 'mistake').news).toMatch(/pawn e4, mistake\.$/);
  expect(saidOn(played, stripOf(played)).news).toMatch(/pawn e4\.$/);
  const again = { ...game, retry: 1, clue: { fen: START_FEN, squares: ['g1'], arrows: [] } } as unknown as Board;
  expect(saidOn(again, { left: 'Find a better move.' } as never).asks).toBe('Find a better move. Hint: the knight on g1.');
});
