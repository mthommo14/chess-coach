import type { GameReview, WrongMoveAnswer } from '@/api/types';

import { newBoard, START_FEN, type Board, type Subject } from '../store/model';
import { BADGE, ON_BADGE } from './GradeMark';
import { overlayOf, type Known } from './overlay';

const known: Known = { fen: START_FEN, review: null, label: null, engine: [] };
const line = (count: number, cursor: number) => ({ start: START_FEN, moves: Array(count).fill({ san: 'e4' }) as never[], cursor });
const board = (subject: object, set: Partial<Board> = {}) => newBoard('b', subject as Subject, set);
const arrow = (from: string, to: string) => ({ from, to, tone: 'neutral' });

describe('the badge of the last move', () => {
  const review = { id: 'g', moves: [{ label: 'Best', mark: null, stop: true }, { label: 'Mistake', mark: null, stop: true, comment: '', reply_line: [], best_line: [] }] } as unknown as GameReview;
  const game = (cursor: number, set: Partial<Board> = {}) => board({ kind: 'game', id: 'g' }, { line: line(2, cursor), ...set });
  test('is for a move that is worth one', () => {
    expect(overlayOf(game(2), { ...known, review }).grade).toBe('mistake');
    expect(overlayOf(game(1), { ...known, review }).grade).toBeNull();
    expect(overlayOf(game(0), { ...known, review }).grade).toBeNull();
  });
  test('and not for another game, or while the move is tried again', () => {
    expect(overlayOf(game(2), { ...known, review: { ...review, id: 'h' } }).grade).toBeNull();
    expect(overlayOf(game(2, { retry: 2 }), { ...known, review }).grade).toBeNull();
  });
  test('between AIs it comes when the game is over', () => expect(overlayOf(board({ kind: 'ai' }), { ...known, label: 'Blunder' }).grade).toBe('blunder'));
});

describe('a move of a review that gave something away', () => {
  const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const slip = { ply: 1, by: 'you', san: 'e4', uci: 'e2e4', label: 'Mistake', mark: null, stop: true, best: 'd4', best_line: [{ uci: 'd2d4', san: 'd4' }], reply_line: [{ uci: 'c7c5', san: 'c5' }], comment: 'Does nothing about 1...c5.' };
  const drawn = (move: object = {}, told?: readonly number[]) =>
    overlayOf(board({ kind: 'game', id: 'g', told }, { line: line(1, 1) }), { ...known, fen: e4, review: { id: 'g', moves: [{ ...slip, ...move }] } as unknown as GameReview }).arrows;
  const reply = { ...arrow('c7', 'c5'), tone: 'bad' };
  const better = { ...arrow('d2', 'd4'), tone: 'good' };
  test('shows the answer that the words speak of', () => {
    expect(drawn()).toEqual([reply]);
    expect(drawn({ comment: 'Lets them win a pawn: the pawn on c7 guarded c5.' })).toEqual([reply]);
    expect(drawn({ comment: 'Leaves the pawn on d4 alone.' })).toEqual([]);
  });
  test('and the better move when it was told, or was the other side’s to find', () => {
    expect(drawn({}, [1])).toEqual([reply, better]);
    expect(drawn({ by: 'opponent' })).toEqual([reply, better]);
  });
  test('and nothing at a good move', () => expect(drawn({ label: 'Best', by: 'opponent' })).toEqual([]));
});

describe('a step of a lesson', () => {
  const step = { arrows: [arrow('f7', 'd8')], highlights: ['f7'] };
  const walk = (cursor: number, more = {}) => board({ kind: 'walk', walk: { board: step }, trying: null, ...more }, { line: line(3, cursor) });
  test('its arrows wait until its moves have been played', () => {
    expect(overlayOf(walk(2), known).arrows).toEqual([]);
    expect(overlayOf(walk(3), known)).toMatchObject({ arrows: step.arrows, squares: ['f7'] });
  });
  test('and they are gone while the player tries a move', () => expect(overlayOf(walk(3, { trying: 'e2e4' }), known).arrows).toEqual([]));
});

describe('moves that are tried', () => {
  const judged = { label: 'Mistake', mark: null };
  const trial = (cursor: number, count: number, more = {}) => board({ kind: 'game' }, { trial: { line: line(count, cursor), before: null, retryOf: null, judged: null, find: null, lead: 0, ...more } as never });
  test('the first one wears what the review makes of it', () => {
    expect(overlayOf(trial(1, 2, { judged }), known).grade).toBe('mistake');
    expect(overlayOf(trial(2, 2, { judged }), known).grade).toBeNull();
  });
  const find = { arrows: [arrow('a1', 'a2')], highlights: ['a1'] };
  test('what the coach asks is drawn once the moves up to it are played, and until one is tried', () => {
    expect(overlayOf(trial(1, 2, { find, lead: 2 }), known).squares).toEqual([]);
    expect(overlayOf(trial(2, 2, { find, lead: 2 }), known)).toMatchObject({ arrows: find.arrows, squares: ['a1'] });
    expect(overlayOf(trial(3, 3, { find, lead: 2, judged }), known)).toMatchObject({ grade: 'mistake', arrows: [], squares: [] });
  });
});

test('a clue belongs to its position', () => {
  const clue = { fen: START_FEN, arrows: [], squares: ['e2'] };
  expect(overlayOf(board({ kind: 'play' }, { clue }), known).squares).toEqual(['e2']);
  expect(overlayOf(board({ kind: 'play' }, { clue }), { ...known, fen: 'another' }).squares).toEqual([]);
});

test('a puzzle that was solved wears a mark on the move that solved it, and one that was shown does not', () => {
  const puzzle = (phase: string, cursor: number) => board({ kind: 'puzzles', session: { puzzle: { phase, puzzle: {}, wrongMoves: [], hintSquare: null } } }, { line: line(3, cursor) });
  expect(overlayOf(puzzle('solved', 3), known).grade).toBe('best');
  expect(overlayOf(puzzle('solved', 2), known).grade).toBeNull();
  expect(overlayOf(puzzle('failed', 3), known).grade).toBeNull();
  expect(overlayOf(puzzle('solving', 3), known).grade).toBeNull();
});

describe('a try at a puzzle that was not the answer', () => {
  const tried = { fen: START_FEN, uci: 'g2g4', san: 'g4', chances: { before: 52, best: 60, after: 45 }, reply: 'e7e5' };
  const puzzle = (phase: string, set: object = {}, last: object = tried) =>
    board({ kind: 'puzzles', session: { puzzle: { phase, puzzle: {}, fen: START_FEN, other: null, wrongMoves: [last], hintSquare: null, ...set } } }, { line: line(2, 2) });
  const reply = { ...arrow('e7', 'e5'), tone: 'bad' };

  test('wears its mark while it stands, with the answer that punishes it', () => {
    expect(overlayOf(puzzle('refuted'), known)).toMatchObject({ grade: 'mistake', arrows: [reply] });
    expect(overlayOf(puzzle('refuted', {}, { ...tried, chances: { before: 52, best: 60, after: 40 } }), known).grade).toBe('blunder');
    // Without Stockfish it is not the answer, and more is not known.
    expect(overlayOf(puzzle('refuted', {}, { fen: START_FEN, uci: 'g2g4', san: 'g4' }), known)).toMatchObject({ grade: 'not-it', arrows: [] });
  });
  test('and when it has gone back, both are on the question until there is a hint or another try', () => {
    expect(overlayOf(puzzle('solving'), known)).toMatchObject({ grade: null, arrows: [arrow('g2', 'g4'), reply] });
    expect(overlayOf(puzzle('solving', { hintSquare: 'e2' }), known)).toMatchObject({ arrows: [], squares: ['e2'] });
    expect(overlayOf(puzzle('solving', { fen: 'another' }), known).arrows).toEqual([]);
    expect(overlayOf({ ...puzzle('solving'), line: line(2, 1) }, known).arrows).toEqual([]);
  });
  test('the answer is the one that "Show me why" plays, once that is known', () => {
    const miss = { uci: 'g2g4', san: 'g4', comment: '', line: [{ uci: 'g2g4' }, { uci: 'd7d5' }] } as unknown as WrongMoveAnswer;
    expect(overlayOf(puzzle('solving'), { ...known, miss }).arrows).toEqual([arrow('g2', 'g4'), { ...arrow('d7', 'd5'), tone: 'bad' }]);
    expect(overlayOf(puzzle('solving'), { ...known, miss: { ...miss, uci: 'a2a3' } }).arrows).toEqual([arrow('g2', 'g4'), reply]);
  });
  test('while the server is still asked no other answer is pointed at, so that the arrow does not go from one piece to another', () => {
    const waits = { ...known, missComes: true };
    expect(overlayOf(puzzle('refuted'), waits)).toMatchObject({ grade: 'mistake', arrows: [] });
    expect(overlayOf(puzzle('solving'), waits).arrows).toEqual([]);
    const miss = { uci: 'g2g4', san: 'g4', comment: '', line: [{ uci: 'g2g4' }, { uci: 'd7d5' }] } as unknown as WrongMoveAnswer;
    expect(overlayOf(puzzle('refuted'), { ...waits, miss }).arrows).toEqual([{ ...arrow('d7', 'd5'), tone: 'bad' }]);
  });
  test('a good one wears a mark of its own, and not the one of the answer', () => {
    expect(overlayOf(puzzle('choosing', { wrongMoves: [] }), known)).toMatchObject({ grade: 'good-move', arrows: [] });
    expect(overlayOf(puzzle('good', { wrongMoves: [] }), known).grade).toBe('good-move');
    // Not the badge of the move that solves it, in its shape or its colour.
    expect(BADGE['good-move']).not.toBe(BADGE.best);
    expect(ON_BADGE[BADGE['good-move']]).not.toEqual(ON_BADGE[BADGE.best]);
    expect(overlayOf(puzzle('weighing', { wrongMoves: [] }), known).grade).toBeNull();
  });
});

test('an arrow of Stockfish is green, and is not drawn over one that is there', () => {
  const clue = { fen: START_FEN, arrows: [arrow('e2', 'e4') as never], squares: [] };
  expect(overlayOf(board({ kind: 'play' }, { clue }), { ...known, engine: ['e2e4', 'd2d4', 'd2d4'] }).arrows).toEqual([arrow('e2', 'e4'), { ...arrow('d2', 'd4'), tone: 'good', quiet: true }]);
});

test('a line that is shown points at what the moved piece attacks', () => {
  const show = { steps: [{ uci: 'g5f7', attacks: ['d8', 'h8'] }], at: 1, arrows: [arrow('a1', 'a2')], highlights: ['a1'] } as never;
  expect(overlayOf(board({ kind: 'game' }, { show }), known).arrows).toEqual([arrow('f7', 'd8'), arrow('f7', 'h8')]);
  expect(overlayOf(board({ kind: 'game' }, { show: { ...(show as object), at: 0 } as never }), known)).toMatchObject({ arrows: [arrow('a1', 'a2')], squares: ['a1'] });
});
