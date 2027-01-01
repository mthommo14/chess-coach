import { Chess } from 'chess.js';

import type { AiGame, Move } from '@/api/types';
import { setTimeZone } from '@/lib/time';

import { fenAt, go } from '../store/line';
import { freeBoard, PLAY, type Board } from '../store/model';
import { gameFrom, gameForTwo, playMove, positionBoard, resign } from '../store/play';
import { aiBoard, playedBoard, setBoard } from '../store/subjects';
import { hasGame, pgnOf, underPicture } from './take';

const who = { me: 'Alex', ai: null };
const read = (pgn: string) => {
  const chess = new Chess();
  chess.loadPgn(pgn);
  return { moves: chess.history(), headers: chess.getHeaders(), start: chess.history({ verbose: true })[0]?.before };
};
const line = (...sans: string[]): readonly Move[] => {
  const chess = new Chess();
  return sans.map((san) => ({ san, uci: chess.move(san).lan }));
};
const others = (sans: readonly Move[], set: Partial<Parameters<typeof playedBoard>[1]> = {}) =>
  playedBoard('b', { id: 'g', outcome: 'lost', color: 'black', opponent: 'example_friend', ended_at: '2026-11-12T03:00:00Z', ...set }, new Chess().fen(), sans);
/** Each side is moved by hand. */
const played = (board: Board, ...ucis: string[]) => ucis.reduce((now, uci) => playMove(now, uci, 0), board);

test('a game of the player says who they are, when it was and how it came out, whatever move of it is on show', () => {
  const board = go(others(line('e4', 'e5', 'Qh5', 'Ke7', 'Qxe5#')), 1);
  expect(read(pgnOf(board, who))).toMatchObject({
    moves: ['e4', 'e5', 'Qh5', 'Ke7', 'Qxe5#'],
    headers: { White: 'example_friend', Black: 'Alex', Date: '2026.11.12', Result: '1-0' },
  });
});

test('what is not known of the day of an old game is a question mark', () => {
  const dateOf = (dated: string) => read(pgnOf(others(line('e4', 'e5'), { ended_at: '1858-01-01T12:00:00Z', dated }), who)).headers.Date;
  expect([dateOf('1858'), dateOf('1858-03')]).toEqual(['1858.??.??', '1858.03.??']);
});

describe('the day of a game is the one the player reads in the app,', () => {
  afterEach(() => setTimeZone('Australia/Perth'));
  const dayOf = (ended_at: string) => read(pgnOf(others(line('e4', 'e5'), { ended_at }), who)).headers.Date;
  test('which begins at midnight in Perth', () => {
    expect(dayOf('2026-11-12T15:59:00Z')).toBe('2026.11.12');
    expect(dayOf('2026-11-12T16:00:00Z')).toBe('2026.11.13');
    expect(dayOf('2026-12-31T23:30:00Z')).toBe('2027.01.01');
  });
  test('and elsewhere when they are elsewhere', () => {
    setTimeZone('America/New_York');
    expect(dayOf('2026-11-12T03:00:00Z')).toBe('2026.11.11');
  });
});

test('a game of others keeps their names', () => {
  const board = others(line('e4', 'e5'), { players: 'Morphy against Duke Karl', outcome: 'drew' });
  expect(read(pgnOf(board, who)).headers).toMatchObject({ White: 'Morphy', Black: 'Duke Karl', Result: '1/2-1/2' });
});

test('a game against Stockfish has its step, and no result while it goes on', () => {
  const board = playMove(gameFrom('b', { color: 'white', level: 4 }), 'e2e4', 0);
  expect(read(pgnOf(board, who))).toMatchObject({ moves: ['e4'], headers: { White: 'Alex', Black: 'Stockfish, step 4', Result: '*' } });
  expect(read(pgnOf(resign(board), who)).headers.Result).toBe('0-1');
});

test('two people at a board have no names, and a position that was set up goes along', () => {
  const start = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
  const board = played(gameForTwo('b', { fen: start, turns: false }), 'e2e4', 'e8e7');
  expect(read(pgnOf(board, who))).toMatchObject({ moves: ['e4', 'Ke7'], headers: { White: '?', Black: '?' }, start });
});

test('a pasted game goes on as it came until somebody plays on in it', () => {
  const pasted = '[Event "Club evening"]\n[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 {the usual} e5 *';
  const moves = positionBoard('b', new Chess().fen(), { opponent: null, subject: { ...PLAY, label: 'A against B', pasted } });
  const board = played(moves, 'e2e4', 'e7e5');
  expect(pgnOf(board, who)).toBe(pasted);
  expect(read(pgnOf(played(board, 'g1f3'), who)).moves).toEqual(['e4', 'e5', 'Nf3']);
});

test('a game between AIs is the one the server has', () => {
  const board = { ...aiBoard('b', { id: 'x', title: 'Opus against Stockfish, step 3' }), line: others(line('e4')).line };
  expect(pgnOf(board, { me: 'Alex', ai: { id: 'x', pgn: 'as the server has it' } as AiGame })).toBe('as the server has it');
  expect(read(pgnOf(board, who)).headers).toMatchObject({ White: 'Opus', Black: 'Stockfish, step 3' });
});

test('only a game with moves can be copied, and not the moves of a puzzle', () => {
  expect(hasGame(freeBoard('b'))).toBe(false);
  expect(hasGame(playMove(freeBoard('b'), 'e2e4', 0))).toBe(true);
  expect(hasGame({ ...setBoard('b', 's'), line: others(line('e4')).line })).toBe(false);
});

test('under a picture stand the last move and what comes next', () => {
  expect(underPicture(freeBoard('b'))).toBe('White to move');
  const board = go(others(line('e4', 'e5', 'Qh5', 'Ke7', 'Qxe5#')), 3);
  expect(underPicture(board)).toBe('2.Qh5, Black to move');
  expect(underPicture(go(board, 5))).toBe('3.Qxe5#, checkmate');
  // It is about what is on the board, also when that lies over the game.
  const trial = { ...board, trial: { line: { ...board.line, start: fenAt(board.line), moves: [], cursor: 0 }, before: null, retryOf: null, judged: null, find: null, lead: 0 } };
  expect(underPicture(trial)).toBe('Black to move');
});
