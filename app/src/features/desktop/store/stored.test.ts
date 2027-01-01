/** The small parts of a board as they come out of storage: what is not as it should be is left out, and never drawn. */
import type { LessonLine } from '@/api/types';

import { startDrill } from '../drill';
import { sentOf } from './carry';
import { boardForCoach } from './forCoach';
import { lineFrom } from './line';
import { newBoard, START_FEN, type Board } from './model';
import { keptThread, readThread } from './persist';
import { gameFrom, positionBoard } from './play';
import { readDrawn, readDrill, readMarks, readShow } from './stored';
import { makeThread } from './threads';

const moves = lineFrom(START_FEN, [{ uci: 'e2e4' }, { uci: 'e7e5' }], 'lesson').moves.map((move, index) => ({ ...move, by: index % 2 ? 'opponent' : 'you' }));
const DRILL = { ...startDrill({ id: 'l1', name: 'The main line', moves, drills: 0, last_mistakes: null } as unknown as LessonLine), at: 1, mistakes: 1, slips: { 0: 'd2d4' } };

test('arrows and squares are on the board, and of a kind that is drawn', () => {
  const [good, off, odd, none] = [{ from: 'e2', to: 'e4', tone: 'good' }, { from: 'e2', to: 'e9', tone: 'good' }, { from: 'g1', to: 'f3', tone: 'x" onload="' }, { from: 'e2' }];
  const drawn = [good, { ...odd, tone: 'neutral' }];
  expect(readMarks({ fen: START_FEN, arrows: [good, off, odd, none], squares: ['e4', 'zz', 4, ''] })).toEqual({ fen: START_FEN, arrows: drawn, squares: ['e4'] });
  expect(readDrawn({ fen: START_FEN, strokes: [off, odd] })).toEqual({ fen: START_FEN, strokes: [drawn[1]] });
  expect(readDrawn({ fen: START_FEN, strokes: [off] })).toBeNull();
  const loop = { fen: START_FEN, strokes: [{ ...good, go: 2 }], asked: true };
  expect(readDrawn(loop)).toEqual(loop);
  expect(readDrawn({ ...loop, strokes: [{ ...good, go: 'x' }], asked: 1 })).toEqual({ fen: START_FEN, strokes: [good] });
  expect(readShow({ start: START_FEN, kind: 'line', arrows: [off], highlights: ['e9'], steps: [{ uci: 'e2e4', attacks: ['d5', '99'] }] })).toMatchObject({ arrows: [], highlights: [], steps: [{ attacks: ['d5'] }] });
});

test('a board on which a king was taken is left out, and the others of its thread are there', () => {
  const taken = { id: 'taken', subject: { kind: 'play' }, line: { start: '4k3/8/8/8/8/8/4R3/4K3 w - - 0 1', moves: [{ uci: 'e2e8', by: 'me' }], cursor: 1 } };
  const thread = keptThread(makeThread('t', 'teal', [positionBoard('mine', START_FEN)]));
  expect(readThread({ ...thread, boards: [taken, ...thread.boards], active: 'taken' })!.thread).toMatchObject({ active: 'mine', boards: [{ id: 'mine' }] });
  expect(readShow({ start: taken.line.start, kind: 'line', steps: [{ uci: 'e2e8' }] })).toBeNull();
});

describe('a game that was played here', () => {
  const { moves: played, start } = lineFrom(START_FEN, ['e2e4', 'd7d5', 'e4d5', 'g8f6'].map((uci) => ({ uci })), (at) => (['me', 'engine', 'coach', 'puzzle'] as const)[at]!);
  const board: Board = { ...gameFrom('p', { level: 3, color: 'white' }), line: { start, moves: played.map((move, at) => (at === 2 ? { ...move, note: 'It takes the pawn.' } : move)), cursor: 3 } };
  const thread = makeThread('t', 'teal', [board]);
  const again = (stored: unknown) => readThread(JSON.parse(JSON.stringify(stored)))!.thread.boards;

  test('is on the server as its moves alone, and comes back with who played them and what was noted', () => {
    const sent = sentOf(thread);
    expect(JSON.stringify(sent)).not.toContain(played[0]!.fen);
    expect(again(sent)).toEqual([board]);
  });

  test('is read as well where an earlier version wrote it, move by move', () => {
    for (const version of [3, 4]) expect(again({ ...keptThread(thread), version })).toEqual([board]);
  });

  test('ends where its moves cannot be read', () => {
    const [read] = again({ ...sentOf(thread), boards: [{ ...board, line: { start, moves: 'e2e4 e2e4 d7d5', by: '?', notes: 'x', cursor: 3 } }] });
    expect(read!.line).toEqual({ start, moves: [{ ...played[0]!, by: 'me' }], cursor: 1 });
  });
});

test('a drill goes on where it was', () => {
  expect(readDrill(JSON.parse(JSON.stringify(DRILL)))).toEqual(DRILL);
});

test('a drill without its slips goes on without them, and the coach can still be asked about it', () => {
  const drill = readDrill({ ...DRILL, slips: null })!;
  expect(drill).toEqual({ ...DRILL, slips: {} });
  const board = newBoard('b', { kind: 'lesson', id: 'lesson-1', name: 'Open Game', count: 1, done: 0, branch: 'l1', drill });
  expect(boardForCoach(board, makeThread('t', 'teal', [board])).lesson).toMatchObject({ wrong_moves: [] });
});

test('a drill stays inside its line, and is none when that cannot be read', () => {
  expect(readDrill({ ...DRILL, at: 40, tries: 'x' })).toMatchObject({ at: 2, tries: 0 });
  for (const bad of [null, {}, { ...DRILL, line: { moves: 'e4' } }, { ...DRILL, line: { ...DRILL.line, moves: [...moves, null] } }]) expect(readDrill(bad)).toBeNull();
});
