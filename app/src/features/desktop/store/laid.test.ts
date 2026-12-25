import type { PlayedMove } from '@/features/puzzle/puzzleMachine';

import { besideWhat, boardWith, facing, laidAlready } from './laid';
import { startTrial } from './layers';
import { lineFrom } from './line';
import { START_FEN, type Board, type Line } from './model';
import { positionBoard } from './play';
import { gameBoard } from './subjects';
import { makeThread } from './threads';

const line = (moves: string, by: PlayedMove['by'] = 'coach'): Line => lineFrom(START_FEN, moves.split(' ').filter(Boolean).map((uci) => ({ uci })), by);
const laid = (id: string, moves: string, name = 'The line'): Board => positionBoard(id, START_FEN, { name, line: line(moves) });
const at = (cursor: number): Board => ({
  ...gameBoard('g', { id: '1', outcome: 'lost', color: 'white', opponent: 'example_friend', ended_at: '2026-12-20T10:00:00Z' }),
  line: { ...line('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6', 'me'), cursor },
});
/** A line in place of the third move of the game. */
const other: Line = lineFrom(line('e2e4 e7e5').moves[1]!.fen, [{ uci: 'g1f3' }, { uci: 'b8c6' }], 'coach');

describe('the board that has the same on it already', () => {
  test('is the one with the same line, also where one of the two goes on for longer', () => {
    const boards = [at(3), laid('one', 'e2e4 e7e5'), laid('two', 'd2d4')];
    expect(laidAlready(boards, line('e2e4 e7e5'))?.id).toBe('one');
    expect(laidAlready(boards, line('e2e4 e7e5 g1f3'))?.id).toBe('one');
    expect(laidAlready(boards, line('d2d4'))?.id).toBe('two');
  });

  test('is none where the lines part, and no game of the player', () => {
    const boards = [at(3), laid('one', 'e2e4 e7e5')];
    expect(laidAlready(boards, line('e2e4 c7c5'))).toBeNull();
    // The position alone is something else than a line from it.
    expect(laidAlready(boards, line(''))).toBeNull();
    expect(laidAlready([at(3)], line('e2e4 e7e5'))).toBeNull();
    // A board without a name is one that the player put there.
    expect(laidAlready([{ ...laid('one', 'e2e4 e7e5'), name: null }], line('e2e4 e7e5'))).toBeNull();
  });
});

describe('a finished game beside a line', () => {
  test('goes to the move that the line stands in place of', () => {
    expect(facing(at(6), other).line.cursor).toBe(3);
    expect(facing(at(0), other).line.cursor).toBe(3);
  });

  test('stays where it is when it shows that move or the position before it', () => {
    for (const board of [at(2), at(3)]) expect(facing(board, other)).toBe(board);
  });

  test('stays where it is while the player tries something, and beside a line that is not from it', () => {
    const tries = startTrial(at(6));
    expect(facing(tries, other)).toBe(tries);
    const board = at(6);
    expect(facing(board, { start: '4k3/8/8/8/8/8/8/4K2R w K - 0 1', moves: other.moves })).toBe(board);
    expect(facing(board, { ...other, moves: [] })).toBe(board);
  });
});

test('two lines from one position of a game each lie beside the game', () => {
  const second = { ...positionBoard('one', other.start, { name: 'The knight', line: other }), id: 'one' };
  const thread = makeThread('t', 'blue', [at(3), second], { active: 'one', pair: ['g', 'one'] });
  expect(besideWhat(thread, 'one', 'two', other.start)).toBe('g');
  expect(besideWhat({ ...thread, active: 'g' }, 'g', 'two', other.start)).toBe('g');
  // Asked at the line itself about the same line.
  expect(besideWhat(thread, 'one', 'one', other.start)).toBe('g');
  expect(boardWith(thread.boards, other.start)?.id).toBe('g');
});
