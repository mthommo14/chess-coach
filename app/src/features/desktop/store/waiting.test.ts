import type { Puzzle, PuzzleSet } from '@/api/types';
import { playUci } from '@/features/puzzle/puzzleMachine';

import { sentenceFor } from '../board/plies';
import { boardForCoach } from './forCoach';
import { startShow, startTrial } from './layers';
import { shownFen, shownMove } from './line';
import { START_FEN } from './model';
import { canMove, move } from './moves';
import { positionBoard } from './play';
import { conceals, isLoading, isPicture, stripOf } from './status';
import { actOnPuzzle, brilliantAt, givesAway, helpedWith, morePuzzles, sessionOf, tells, wantsMore } from './subjects';
import { waitingBegun, waitingBoard, waitingFailed, waitingOf } from './waiting';

const after = (fen: string, uci: string) => playUci(fen, uci)!.fen;
/** Black has played f6 and g5, and White has mate in one. */
const BEFORE = after(after(after(START_FEN, 'e2e4'), 'f7f6'), 'd2d4');
const MATE = after(BEFORE, 'g7g5');
const puzzle = (id: string, more: Partial<Puzzle> = {}) =>
  ({ id, kind: 'tactic', source: 'lichess', themes: ['mateIn1'], fen: MATE, orientation: 'white', lead_in: { uci: 'g7g5', san: 'g5' }, fen_before_lead_in: BEFORE, solution: [{ uci: 'd1h5', san: 'Qh5#' }], acceptable: [], refutation: [], explanation: '', ...more }) as unknown as Puzzle;
const set = (...puzzles: Puzzle[]) => ({ id: 's', title: 'Mates', count: puzzles.length, attempted: 0, solved_first_try: 0, puzzles }) as unknown as PuzzleSet;
const board = () => waitingBoard('b', 'Mate in one', { puzzle_id: 'lichess:a', fen: MATE, orientation: 'white', last_move: 'g7g5' }, { count: 10, theme: 'mateIn1', first: 'lichess:a' });

test('it stands on the board with the move that led to it, ready for a move, and tells nothing', () => {
  const waits = board();
  expect(shownFen(waits)).toBe(MATE);
  expect(shownMove(waits)).toEqual({ from: 'g7', to: 'g5' });
  expect(canMove(waits)).toBe(true);
  expect(isLoading(waits)).toBe(false);
  expect(conceals(waits)).toBe(true);
  expect(stripOf(waits)).toMatchObject({ left: 'White to play', right: null });
  expect(sentenceFor(waits)).toBe('This is live. Make your move, or pick another one.');
});

test('a set of mates in one says so over the board, and any other gives nothing away', () => {
  const strip = (title: string, one = puzzle('lichess:a')) => stripOf(waitingBegun(board(), { ...set(one), title }, 5)).left;
  expect(strip('Mate in one')).toBe('White mates in one move');
  expect(strip('Checkmate in 1 (10)')).toBe('White mates in one move');
  expect(strip('Checkmate in one', puzzle('lichess:a', { themes: ['mateIn2'] }))).toBe('White to play and win');
  expect(strip('Calculate')).toBe('White to play and win');
  expect(strip('Take care', puzzle('own:a', { kind: 'safe_move', themes: [], acceptable: [{ uci: 'd1h5', san: 'Qh5#', win: 100 }, { uci: 'd1g4', san: 'Qg4', win: 60 }] }))).toBe('White has 2 right moves');
});

test('beside the lessons a position tells nothing until something is played on it', () => {
  const picture = positionBoard('p', MATE);
  expect(isPicture(picture, 'lessons')).toBe(true);
  expect(isPicture(picture, null)).toBe(false);
  expect(isPicture(move(picture, 'd1h5', 0), 'lessons')).toBe(false);
});

test('the move stays on the board until the set is here, and there is no second one', () => {
  const tried = move(board(), 'd1h5', 1);
  expect(waitingOf(tried)?.tried).toBe('d1h5');
  expect(shownMove(tried)).toEqual({ from: 'd1', to: 'h5' });
  expect(canMove(tried)).toBe(false);
  expect(conceals(tried)).toBe(true);
  expect(move(tried, 'e4e5', 2)).toBe(tried);
});

test('the right move solves the puzzle as soon as the set is here', () => {
  const begun = waitingBegun(move(board(), 'd1h5', 1), set(puzzle('lichess:a'), puzzle('lichess:b')), 5);
  expect(begun.id).toBe('b');
  expect(begun.subject).toMatchObject({ id: 's', title: 'Mates', count: 2, done: 1, waits: null });
  expect(sessionOf(begun)).toMatchObject({ index: 0, puzzle: { phase: 'solved' }, pendingAttempt: { puzzle_id: 'lichess:a', first_try: true } });
});

test('another one is looked at, and a bad one is taken back and counts', () => {
  const looked = waitingBegun(move(board(), 'a2a3', 1), set(puzzle('lichess:a')), 5);
  expect(sessionOf(looked)?.puzzle).toMatchObject({ phase: 'weighing', mistakes: 0 });
  const begun = [{ type: 'weighed', chances: { before: 90, best: 100, after: 60 }, now: 6 } as const, { type: 'taken_back' } as const].reduce(actOnPuzzle, looked);
  expect(shownFen(begun)).toBe(MATE);
  expect(shownMove(begun)).toEqual({ from: 'g7', to: 'g5' });
  expect(sessionOf(begun)?.puzzle).toMatchObject({ phase: 'solving', mistakes: 1, wrongMoves: [{ uci: 'a2a3' }] });
});

test('begun without a move it waits for the first', () => {
  const begun = waitingBegun(board(), set(puzzle('lichess:a')), 5);
  expect(shownFen(begun)).toBe(MATE);
  expect(sessionOf(begun)?.puzzle).toMatchObject({ phase: 'solving', mistakes: 0 });
});

test('a set that begins with something else does not count the move', () => {
  const begun = waitingBegun(move(board(), 'a2a3', 1), set(puzzle('lichess:x', { fen: START_FEN, lead_in: null, fen_before_lead_in: null })), 5);
  expect(sessionOf(begun)?.puzzle).toMatchObject({ phase: 'solving', mistakes: 0 });
});

test('without a set the move is taken back, and the next one asks again', () => {
  const failed = waitingFailed(move(board(), 'd1h5', 1));
  expect(waitingOf(failed)).toMatchObject({ tried: null, failed: true });
  expect(shownFen(failed)).toBe(MATE);
  expect(waitingOf(move(failed, 'd1h5', 2))).toMatchObject({ tried: 'd1h5', failed: false });
});

test('the coach is told which puzzle it is and that it is not solved', () => {
  expect(boardForCoach(board())).toMatchObject({ mode: 'puzzle', fen: MATE, moves: [], puzzle: { set_id: null, puzzle_id: 'lichess:a', status: 'solving' } });
});

describe('a practice without an end', () => {
  const begun = (...puzzles: Puzzle[]) => waitingBegun(board(), { ...set(...puzzles), endless: true }, 5);

  test('asks for the next puzzle when the last one is done, and not before', () => {
    const solving = begun(puzzle('lichess:a'));
    expect(wantsMore(solving)).toBeNull();
    const solved = move(solving, 'd1h5', 6);
    // Its result goes to the server first.
    expect(wantsMore(solved)).toBeNull();
    const session = sessionOf(solved)!;
    const saved = { ...solved, subject: { ...solved.subject, session: { ...session, pendingAttempt: null } } } as typeof solved;
    expect(wantsMore(saved)).toEqual({ set: 's', have: 1 });
    const grown = morePuzzles(saved, [puzzle('lichess:b')], 1, 7);
    expect(sessionOf(grown)).toMatchObject({ index: 0, set: { count: 2 } });
    expect(grown.subject).toMatchObject({ count: 0, done: 1 });
    // The same answer twice changes nothing.
    expect(morePuzzles(grown, [puzzle('lichess:b')], 1, 8)).toBe(grown);
  });
});

test('a brilliant move has its mark once the puzzle is over, and not a moment before', () => {
  const solving = waitingBegun(board(), set(puzzle('lichess:a', { brilliant: { kind: 'queen' } as never })), 5);
  expect(brilliantAt(solving)).toBeNull();
  expect(brilliantAt(move(solving, 'd1h5', 6))).toBe(2);
});

test('what a wrong try runs into is shown without a score, for it begins with the puzzle itself', () => {
  const solving = waitingBegun(board(), set(puzzle('lichess:a')), 10);
  const shown = startShow(solving, { title: null, start: MATE, steps: [], at: 0, playing: false } as never);
  for (const one of [shown, startTrial(solving)]) {
    expect(conceals(one)).toBe(true);
    expect(stripOf(one).right).toMatchObject({ says: 'Best move hidden until you solve it' });
  }
});

describe('what the coach helps with counts', () => {
  const solving = () => waitingBegun(board(), set(puzzle('lichess:a')), 10);
  const [clued, told] = ['puzzle_clue', 'puzzle_answer'].map((tool) => sessionOf(helpedWith(solving(), tool))!.puzzle);
  test('a clue as a hint, and the answer as shown', () => {
    expect(clued).toMatchObject({ hints: 1, revealed: false });
    expect(told).toMatchObject({ hints: 0, revealed: true });
    expect(sessionOf(helpedWith(solving(), 'show_line'))!.puzzle).toMatchObject({ hints: 0, revealed: false });
  });
  test('and so does a line that begins with the move, and no other line', () => {
    const line = (uci: string) => ({ fen: MATE, moves: [{ uci }] }) as unknown as Parameters<typeof givesAway>[1];
    expect(sessionOf(givesAway(solving(), line('d1h5')))!.puzzle!.revealed).toBe(true);
    expect(sessionOf(givesAway(solving(), line('d1g4')))!.puzzle!.revealed).toBe(false);
  });
  test('and so do words that name the move, unless the player had found it', () => {
    const revealed = (says: string, asked = 'What is the answer?', one = solving()) => sessionOf(tells(one, says, asked))!.puzzle!.revealed;
    expect(['[Qh5#]', 'It is 3.Qh5.', 'Play Qh5, and it is over.'].map((says) => revealed(says))).toEqual([true, true, true]);
    expect(['Look at the queen.', 'Qh5xe8 is no move.', 'What does h5 have to do with it?'].map((says) => revealed(says))).toEqual([false, false, false]);
    expect(revealed('Yes, Qh5 is mate.', 'Is queen to h5 good?')).toBe(false);
    const pawn = waitingBegun(board(), set(puzzle('lichess:a', { solution: [{ uci: 'e4e5', san: 'e5' }] })), 10);
    expect(revealed('Your pawn can go to e5 later.', undefined, pawn)).toBe(false);
    expect(revealed('3.e5 opens the line.', undefined, pawn)).toBe(true);
  });
});
