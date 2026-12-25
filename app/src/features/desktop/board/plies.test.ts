import { newBoard, START_FEN, type Subject } from '../store/model';
import { gradesFor, sentenceFor } from './plies';

const says = (subject: object) => sentenceFor(newBoard('b', subject as Subject));

describe('the sentence in place of the moves', () => {
  const parts = [
    { id: 'moves', name: 'The moves', done: true },
    { id: 'after', name: 'What comes next', done: false },
  ];
  test('a lesson says which of its parts is on the board', () => {
    expect(says({ kind: 'walk', walk: { parts, part: 'after', step: 1, steps: 4, status: 'asking' } })).toBe('Part 2 of 2: What comes next');
    expect(says({ kind: 'walk', walk: { parts, part: 'moves', step: 3, steps: 3, status: 'part_done' } })).toBe('Part 1 of 2: The moves');
  });
  test('a lesson that is still loading says nothing', () => expect(says({ kind: 'walk', walk: null })).toBeNull());

  const answer = { uci: 'd3h7', san: 'Bxh7+' };
  test('a move to find is asked for, and what the note says of it is kept back', () => {
    expect(says({ kind: 'note', answer, question: null, text: 'The bishop takes on h7.' })).toBe('Find the best move.');
    expect(says({ kind: 'note', answer, question: 'How does White win a pawn?', text: 'The bishop takes on h7.' })).toBe('How does White win a pawn?');
  });
  test('without one the note speaks for itself', () => {
    expect(says({ kind: 'note', answer: null, question: null, text: 'White is a pawn up.' })).toBe('White is a pawn up.');
    expect(says({ kind: 'note', answer: null, question: null, text: '' })).toBeNull();
  });
});

test('the good move of a puzzle that is not its answer has a mark in the list of moves, while the puzzle stands at it and after it has ended with it', () => {
  const at = (phase: string) => {
    const subject = { kind: 'puzzles', id: 's', session: { puzzle: { phase, puzzle: { solution: [] } } } } as unknown as Subject;
    const marks = gradesFor(newBoard('b', subject, { line: { start: START_FEN, moves: Array(3).fill({ san: 'e4', uci: 'e2e4' }) as never[], cursor: 3 } }), null);
    return [0, 1, 2].map(marks);
  };
  expect(at('choosing')).toEqual([null, null, 'good-move']);
  expect(at('good')).toEqual([null, null, 'good-move']);
  for (const phase of ['solving', 'weighing', 'refuted', 'solved']) expect(at(phase)).toEqual([null, null, null]);
});
