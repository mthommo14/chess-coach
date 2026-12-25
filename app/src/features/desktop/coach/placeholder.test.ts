import type { PuzzleSet, Walk } from '@/api/types';
import { sessionAt } from '@/features/puzzle/session';

import { step } from '../store/line';
import { freeBoard, newBoard, START_FEN, type Choices, type Subject } from '../store/model';
import { gameFrom, resign } from '../store/play';
import { actOnPuzzle, setBoard, withPuzzle } from '../store/subjects';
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

test('on an earlier position of a puzzle, and while the player is asked how to go on, no move is asked for', () => {
  const puzzle = { id: 'a', kind: 'tactic', fen: '6k1/5ppp/8/8/8/P7/5PPP/3R2K1 w - - 0 2', orientation: 'white', lead_in: { uci: 'h8g8', san: 'Kg8' }, fen_before_lead_in: '7k/5ppp/8/8/8/P7/5PPP/3R2K1 b - - 0 1', solution: [{ uci: 'd1d8', san: 'Rd8#' }], themes: [] };
  const opened = withPuzzle(setBoard('b', 's'), sessionAt({ set: { id: 's', puzzles: [puzzle] } as unknown as PuzzleSet, progress: { version: 1, results: {} } }, 0, 0));
  const board = actOnPuzzle(opened, { type: 'lead_in_played', now: 1 });
  const choosing = actOnPuzzle(actOnPuzzle(board, { type: 'move', uci: 'd1a1', now: 2, weigh: true }), { type: 'weighed', chances: { before: 50, best: 90, after: 60 }, now: 3 });
  expect([board, step(board, -1), choosing].map((one) => placeholderOf(null, one, null))).toEqual(['Ask, or type a move', 'Ask about this position', 'Ask about this position']);
});
