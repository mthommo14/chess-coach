import type { Lesson, LessonLeave, LessonMove } from '@/api/types';

import { branchName, openingLine, startHere } from './lessonModel';

const move = (uci: string, san: string, by: 'you' | 'opponent', note: string | null = null): LessonMove => ({
  uci, san, by, note, win: 50, popularity: null, games: 0, source: 'book',
});
const START_MOVES = [move('e2e4', 'e4', 'you'), move('e7e5', 'e5', 'opponent')];
const line = (id: string, last: LessonMove) => ({ id, name: id, drills: 0, last_mistakes: null, moves: [...START_MOVES, last] });
const leave = (by: 'you' | 'opponent', games: number): LessonLeave => ({
  fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
  move: { uci: 'f1c4', san: 'Bc4' }, by, lesson_moves: [{ uci: 'b1c3', san: 'Nc3' }], games,
});
const lesson = (...leaves: LessonLeave[]) =>
  ({
    lines: [line('a', move('g1f3', 'Nf3', 'you')), line('b', move('b1c3', 'Nc3', 'you', 'Develop.'))],
    your_record: { games: 4, wins: 2, draws: 0, losses: 2, last_played: null, leaves },
  }) as unknown as Lesson;

test('a lesson starts with the move the player keeps leaving out', () => {
  expect(startHere(lesson(leave('you', 2)))).toMatchObject({ line: { id: 'b' }, ply: 3, move: { san: 'Nc3' } });
});

test('one game, or the opponent leaving, says nothing about where to start', () => {
  expect(startHere(lesson(leave('you', 1), leave('opponent', 5)))).toBeNull();
  expect(startHere({ ...lesson(), your_record: null })).toBeNull();
});

test('a lesson opens on the line to learn first, then on the first one not drilled', () => {
  expect(openingLine(lesson(leave('you', 2))).id).toBe('b');
  expect(openingLine(lesson()).id).toBe('a');
  const [a, b] = lesson().lines;
  expect(openingLine({ ...lesson(), lines: [{ ...a!, drills: 1 }, b!] }).id).toBe('b');
  expect(openingLine({ ...lesson(), lines: [{ ...a!, drills: 1 }, { ...b!, drills: 2 }] }).id).toBe('a');
});

test('a line is named by the moves that tell it from the others', () => {
  const { lines } = lesson();
  expect(branchName({ lines }, lines[0]!)).toBe('2.Nf3');
  expect(branchName({ lines }, lines[1]!)).toBe('2.Nc3');
  const longer = { ...lines[0]!, id: 'c', moves: [...lines[0]!.moves, move('b8c6', 'Nc6', 'opponent'), move('f1b5', 'Bb5', 'you')] };
  const other = { ...lines[0]!, id: 'd', moves: [...lines[0]!.moves, move('g8f6', 'Nf6', 'opponent')] };
  expect([longer, other, lines[1]!].map((line) => branchName({ lines: [longer, other, lines[1]!] }, line))).toEqual(['2...Nc6 3.Bb5', '2...Nf6', '2.Nc3']);
});
