import type { BoardEvent } from '@/api/types';

import { freeBoard, START_FEN, type Board } from './model';
import { move } from './moves';
import { step } from './line';
import { startTrial } from './layers';
import { canTakeBack, engineMove, gameFrom, isGame, onOwnBoard, owesMove, playAgain, playEnding, playFen, playMove, positionBoard, resign, resultOf, takeBack } from './play';
import { setBoard } from './subjects';
import { howItEnded } from './status';

const fresh = () => freeBoard('a');
const black = () => gameFrom('a', { color: 'black', level: 3 });
const sans = (board: Board) => board.line.moves.map((one) => `${one.san} ${one.by}`);

test('a move starts the game, and Stockfish answers the position it was asked about', () => {
  const one = move(fresh(), 'e2e4', 0);
  expect(owesMove(one)).toBe(true);
  const two = engineMove(one, playFen(one), 'e7e5', 3);
  expect(sans(two)).toEqual(['e4 me', 'e5 engine']);
  expect(owesMove(two)).toBe(false);
});

test('an answer that comes after the game has moved on is dropped', () => {
  const one = move(fresh(), 'e2e4', 0);
  const asked = playFen(one);
  const taken = takeBack(one);
  expect(engineMove(taken, asked, 'e7e5', 3)).toBe(taken);
  const again = move(taken, 'd2d4', 0);
  expect(engineMove(again, asked, 'e7e5', 3)).toBe(again);
});

test('from its first answer on it is a game at that step, whatever is measured later', () => {
  const one = move(fresh(), 'e2e4', 0);
  expect(one.opponent).toBe('near');
  expect(engineMove(one, playFen(one), 'e7e5', 6).opponent).toBe(6);
});

test('the player moves only their own pieces, in their own turn', () => {
  const one = move(fresh(), 'e2e4', 0);
  expect(move(one, 'd2d4', 0)).toBe(one);
  expect(move(one, 'e7e5', 0)).toBe(one);
});

test('Black lets Stockfish begin', () => {
  expect(black().orientation).toBe('black');
  expect(owesMove(black())).toBe(true);
  expect(sans(engineMove(black(), START_FEN, 'e2e4', 3))).toEqual(['e4 engine']);
});

describe('what the coach plays because the player asked for it', () => {
  const event = (set: Partial<BoardEvent>) =>
    ({ id: 'e', kind: 'line', fen: START_FEN, orientation: 'white', caption: '', arrows: [], highlights: [], prompt: null, answers: [], answer_kind: null, point: null, place: 'here', lead: null, walk: null, moves: [], ...set }) as BoardEvent;
  const line = event({ moves: [{ uci: 'e2e4', san: 'e4', note: null }, { uci: 'e7e5', san: 'e5', note: null }] });

  test('is on the board itself, and goes back in one press', () => {
    const played = onOwnBoard(fresh(), line)!;
    expect(sans(played)).toEqual(['e4 coach', 'e5 coach']);
    expect(played.trial).toBeNull();
    expect(takeBack(played).line.moves).toEqual([]);
  });

  test('is only for the position it was thought out for', () => {
    expect(onOwnBoard(move(fresh(), 'd2d4', 0), line)).toBeNull();
  });

  test('never changes a game that was played, a puzzle or a lesson, and a question is never on the board itself', () => {
    expect(onOwnBoard(setBoard('s', 'set'), line)).toBeNull();
    expect(onOwnBoard(fresh(), event({ kind: 'find_move' }))).toBeNull();
  });

  test('can set up a position, with nobody answering in it', () => {
    const fen = '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1';
    const set = onOwnBoard(move(fresh(), 'e2e4', 0), event({ kind: 'position', fen }))!;
    expect(set).toMatchObject({ opponent: null, line: { start: fen, moves: [] } });
    expect(owesMove(move(set, 'e3d4', 0))).toBe(false);
  });
});

test('taking back undoes the player\'s move and the answer to it', () => {
  const one = move(fresh(), 'e2e4', 0);
  const two = engineMove(one, playFen(one), 'e7e5', 3);
  expect(takeBack(two).line.moves).toEqual([]);
  expect(sans(takeBack(move(two, 'g1f3', 0)))).toEqual(['e4 me', 'e5 engine']);
  const begun = engineMove(black(), START_FEN, 'e2e4', 3);
  expect(canTakeBack(begun)).toBe(false);
  expect(takeBack(begun)).toBe(begun);
});

test('looking back at an earlier move, a move is a trial and the game is untouched', () => {
  const one = move(fresh(), 'e2e4', 0);
  const two = engineMove(one, playFen(one), 'e7e5', 3);
  const tried = move(step(two, -2), 'd2d4', 0);
  expect(tried.trial!.line.moves).toHaveLength(1);
  expect(sans(tried)).toEqual(sans(two));
  expect(owesMove(startTrial(one))).toBe(false);
});

test('a finished game takes no more moves', () => {
  let board = fresh();
  for (const [mine, theirs] of [['f2f3', 'e7e5'], ['g2g4', 'd8h4']] as const) {
    board = move(board, mine, 0);
    board = engineMove(board, playFen(board), theirs, 3);
  }
  expect(owesMove(board)).toBe(false);
  expect(move(board, 'a2a3', 0)).toBe(board);
  expect(playEnding(board)).toBe('checkmate');
  expect(resultOf(board)).toBe('lost');
  expect(playAgain(board, 'next')).toMatchObject({ side: 'white', line: { moves: [] } });
  // With the other colour Stockfish has the first move.
  const other = playAgain(board, 'next', 'black');
  expect(other).toMatchObject({ side: 'black', orientation: 'black', line: { moves: [] } });
  expect(owesMove(other)).toBe(true);
});

test('playing on starts from the position, as the side to move', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const on = gameFrom('b', { fen, title: 'Rapid loss', level: 5 });
  expect(on).toMatchObject({ side: 'black', opponent: 5, line: { start: fen, moves: [] } });
  expect(owesMove(on)).toBe(false);
});

test('giving up ends the game, and taking a move back goes on with it', () => {
  const one = move(fresh(), 'e2e4', 0);
  const given = resign(engineMove(one, playFen(one), 'e7e5', 3));
  expect(resultOf(given)).toBe('lost');
  expect(isGame(given)).toBe(false);
  expect(move(given, 'g1f3', 0)).toBe(given);
  expect(isGame(engineMove(one, playFen(one), 'e7e5', 3))).toBe(true);
  expect(resultOf(takeBack(given))).toBeNull();
  // A board that was never touched is no game to give up.
  expect(resign(fresh())).toEqual(fresh());
});

test('alone on a board the player moves both sides', () => {
  const alone = positionBoard('p', START_FEN);
  const two = move(move(alone, 'e2e4', 0), 'e7e5', 0);
  expect(sans(two)).toEqual(['e4 me', 'e5 me']);
  expect(owesMove(two)).toBe(false);
  expect(resultOf(two)).toBeNull();
  // The next move of a line that is being read is a step along it, not a try.
  expect(move(step(two, -2), 'e2e4', 0)).toMatchObject({ trial: null, line: { cursor: 1 } });
});

describe('the first queen', () => {
  const PAWNS = '4k3/P6p/8/8/8/8/7p/K7 w - - 0 1';
  const game = (goal: 'queen' | 'win') => gameFrom('q', { fen: PAWNS, color: 'white', level: 1, goal });

  test('ends the game where that is what it is about, for whoever made it', () => {
    const mine = playMove(game('queen'), 'a7a8q', 0);
    expect([playEnding(mine), resultOf(mine), owesMove(mine), howItEnded(mine)]).toEqual(['queen', 'won', false, 'The first queen. You won']);
    const theirs = playMove(game('queen'), 'a1b1', 0);
    const lost = engineMove(theirs, playFen(theirs), 'h2h1q', 1);
    expect([playEnding(lost), resultOf(lost), howItEnded(lost)]).toEqual(['queen', 'lost', 'The first queen. Stockfish won']);
    expect(howItEnded(playMove(game('queen'), 'a7a8n', 0))).toBe('The first pawn on the last row. You won');
  });

  test('is a move like any other in every other game', () => {
    expect(playEnding(playMove(game('win'), 'a7a8q', 0))).toBeNull();
  });
});
