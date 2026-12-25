import type { PuzzleSet, Walk } from '@/api/types';
import { sessionAt } from '@/features/puzzle/session';

import { freeBoard, newBoard, START_FEN, type Choices, type Subject } from '../store/model';
import { gameFrom, resign } from '../store/play';
import { placeholderOf } from './placeholder';

const at = (subject: Subject, choices: Choices | null = null) => placeholderOf(null, newBoard('b', subject), choices);
const choices = (start: Choices['options'][number]['start']): Choices => ({ prompt: null, options: [{ label: 'One', message: 'One', detail: null, start }] });

test('every page of the library asks for what it is about', () => {
  expect(placeholderOf('puzzles', freeBoard('b'), null)).toBe('What do you want to practise?');
  expect(placeholderOf('you', freeBoard('b'), choices(null))).toBe('Or tell me what to change');
});

test('a lesson asks how, then for a move, and otherwise for anything', () => {
  const walk = (kind: 'find_move' | 'position'): Subject => ({ kind: 'walk', id: 'w', title: '', walk: { board: { kind } } as Walk, from: 0, going: true, trying: null, reply: null });
  expect(placeholderOf(null, freeBoard('b'), choices({ how: 'together', opening: 'x' }))).toBe('Or tell me what you know already');
  expect(at(walk('position'), choices(null))).toBe('Ask, or type a move');
  expect(at(walk('find_move'))).toBe('Ask, or type a move');
  expect(at(walk('position'))).toBe('Ask anything');
});

test('a move can be typed in a game until it is over', () => {
  const game = gameFrom('b', { color: 'white', level: 3 });
  expect([game, resign(game), freeBoard('b')].map((board) => placeholderOf(null, board, null))).toEqual(['Ask, or type a move', 'Ask anything', 'Ask anything']);
});

test('a move can be typed in a puzzle until it is over, and then there is the reason to ask for', () => {
  const puzzle = { id: 'a', kind: 'tactic', fen: START_FEN, orientation: 'white', lead_in: null, fen_before_lead_in: null, solution: [{ uci: 'e2e4', san: 'e4' }] };
  const set = { id: 's', puzzles: [puzzle] } as unknown as PuzzleSet;
  const puzzles = (results: object): Subject => ({ kind: 'puzzles', id: 's', title: null, count: 1, done: 0, resume: null, waits: null, session: sessionAt({ set, progress: { version: 1, results: results as never } }, 0, 0) });
  expect(at(puzzles({}))).toBe('Ask, or type a move');
  expect(at(puzzles({ a: { result: 'solved', firstTry: true, mistakes: 0, hints: 0 } }))).toBe('Ask why it works');
});
