import type { AiGame, BoardEvent } from '@/api/types';

import { endShow, pauseShow, showEvent } from '../store/layers';
import { extend } from '../store/line';
import { freeBoard, newBoard, START_FEN, type Board, type Line, type Subject } from '../store/model';
import { aheadOf, courseOn, frameOf, lasting, lineOn, refusedOf, saidOf } from './onShow';

const line = (...ucis: string[]): Line => ucis.reduce((so, uci) => extend(so, uci, 'me')!, { start: START_FEN, moves: [], cursor: 0 } as Line);
const board = (subject: object, set: Partial<Board> = {}) => newBoard('b', subject as Subject, set);

describe('when a move can be lined up', () => {
  test('while Stockfish thinks, and not when nobody answers', () => {
    expect(aheadOf(freeBoard('b', { line: line('e2e4') }), null)).toBe('white');
    expect(aheadOf(freeBoard('b', { line: line('e2e4', 'e7e5') }), null)).toBeNull();
    expect(aheadOf(freeBoard('b', { line: line('e2e4'), opponent: null }), null)).toBeNull();
  });
  test('not while the player looks back', () => expect(aheadOf(freeBoard('b', { line: { ...line('e2e4'), cursor: 0 } }), null)).toBeNull());
  test('while a puzzle answers', () => {
    const puzzle = (phase: string) => board({ kind: 'puzzles', session: { puzzle: { phase } } }, { side: 'black' });
    expect(aheadOf(puzzle('replying'), null)).toBe('black');
    expect(aheadOf(puzzle('solving'), null)).toBeNull();
  });
  test('while the line of an opening answers', () => {
    const drill = (at: number) => board({ kind: 'lesson', drill: { line: { moves: [{ by: 'you' }, { by: 'opponent' }] }, at } });
    expect(aheadOf(drill(1), null)).toBe('white');
    expect(aheadOf(drill(0), null)).toBeNull();
    expect(aheadOf(drill(2), null)).toBeNull();
  });
  test('in a game between AIs only for who plays in it', () => {
    const game = (white: string) => ({ id: 'g', white: { id: white }, black: { id: 'opus' } }) as unknown as AiGame;
    const ai = (status: string) => board({ kind: 'ai', id: 'g', status, mine: null }, { line: line('e2e4') });
    expect(aheadOf(ai('playing'), game('you'))).toBe('white');
    expect(aheadOf(ai('playing'), game('fable'))).toBeNull();
    expect(aheadOf(ai('paused'), game('you'))).toBeNull();
    expect(aheadOf(ai('playing'), null)).toBeNull();
  });
});

describe('the frame round a board', () => {
  const event = { id: 'e', kind: 'line', place: 'over', fen: START_FEN, orientation: 'white', caption: 'The open game', arrows: [], highlights: [], moves: [{ uci: 'e2e4', san: 'e4', note: null }, { uci: 'e7e5', san: 'e5', note: null }], prompt: null, answers: [], answer_kind: null } as unknown as BoardEvent;
  test('says that the coach moves the pieces there now: not when that has stopped, and not where it is over', () => {
    const plays = showEvent(freeBoard('b'), event, true);
    expect(frameOf(plays, true)).toBe('coach');
    expect(frameOf(pauseShow(plays), true)).toBeNull();
    expect(frameOf(showEvent(freeBoard('b'), event, false), true)).toBeNull();
    expect(frameOf(endShow(plays), true)).toBeNull();
  });
  test('is never round the one of two boards that is not meant', () => expect(frameOf(showEvent(freeBoard('b'), event, true), false)).toBeNull());
  test('has four corners where a move is asked for, on either of two boards', () => {
    const asks = showEvent(freeBoard('b'), { ...event, kind: 'find_move', moves: [] }, true);
    expect([frameOf(asks, true), frameOf(asks, false)]).toEqual(['both', 'both']);
  });
});

test('the line under the board is that of whatever is on it', () => {
  const show = { start: START_FEN, steps: [{ uci: 'd2d4', san: 'd4', fen: 'x' }], at: 1 } as never;
  const under = { line: line('e2e4') };
  expect(lineOn(freeBoard('b', under)).moves[0]!.san).toBe('e4');
  expect(lineOn(freeBoard('b', { ...under, show }))).toMatchObject({ cursor: 1, moves: [{ san: 'd4' }] });
});

test('who goes along the moves takes steps, and what goes on by itself does not', () => {
  const game = board({ kind: 'game', ready: true }, { line: line('e2e4', 'e7e5') });
  expect(courseOn({ ...game, line: { ...game.line, cursor: 1 } })).toBe(courseOn(game));
  expect(courseOn({ ...game, runs: true })).toBeNull();
  // A move that is new makes new moves of it.
  expect(courseOn({ ...game, line: line('e2e4', 'e7e5') })).not.toBe(courseOn(game));
  const show = { start: START_FEN, steps: [], at: 0, until: 0, playing: false } as never;
  expect(courseOn({ ...game, show })).not.toBe(courseOn(game));
});

test('every wrong move counts, wherever it was made', () => {
  expect(refusedOf(board({ kind: 'note', tries: 2 }))).toBe(2);
  expect(refusedOf(board({ kind: 'puzzles', session: { puzzle: { wrongCount: 1 } } }))).toBe(1);
  expect(refusedOf(board({ kind: 'lesson', drill: { mistakes: 3 } }))).toBe(3);
  expect(refusedOf(freeBoard('b'))).toBe(0);
});

test('a move is said with who made it', () => {
  expect(saidOf(line('e2e4'))).toBe('White, pawn e4');
  expect(saidOf(line('e2e4', 'd7d5', 'e4d5', 'd8d5'))).toBe('Black, queen takes d5');
  expect(saidOf({ ...line('e2e4'), cursor: 0 })).toBe('Before the first move');
  expect(saidOf(line())).toBe('');
});

test('how long something takes', () => {
  expect(lasting('thinking', 0)).toBe('thinking');
  expect(lasting('thinking', 12)).toBe('thinking for 12 s');
  expect(lasting('thinking', 192)).toBe('thinking for 3 min 12 s');
});
