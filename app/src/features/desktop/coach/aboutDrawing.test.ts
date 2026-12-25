import type { PuzzleSet } from '@/api/types';
import type { UserItem } from '@/features/chat/chatReducer';
import { sessionAt } from '@/features/puzzle/session';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import { boardForCoach } from '../store/forCoach';
import { lineFrom, step } from '../store/line';
import { newBoard, START_FEN, type Stroke } from '../store/model';
import { positionBoard } from '../store/play';
import { actOnPuzzle, setBoard, withPuzzle } from '../store/subjects';
import { drewWith, pressFor, questionAbout, withDrawing } from './aboutDrawing';

const mark = (from: string, tone: Stroke['tone'] = 'neutral'): Stroke => ({ from, to: from, tone });
const arrow = (from: string, to: string): Stroke => ({ from, to, tone: 'neutral' });

test.each<[string, readonly Stroke[], string]>([
  ['a move', [arrow('g1', 'f3')], 'What about this move?'],
  ['the way a queen could go', [arrow('d1', 'd8')], 'What about this move?'],
  ['an arrow from an empty square', [arrow('e4', 'e5')], 'What about this?'],
  ['a plan', [arrow('g1', 'f3'), arrow('f3', 'e5')], 'What do you think of this plan?'],
  ['two moves of one piece', [arrow('g1', 'f3'), arrow('g1', 'h3')], 'Which of these is better?'],
  ['a square', [mark('e4')], 'What about this square?'],
  ['squares', [mark('e4'), mark('d4')], 'What about these squares?'],
  ['a piece crossed out', [mark('g8', 'bad')], 'What about getting rid of this knight?'],
  ['two of them', [mark('g8', 'bad'), mark('f8', 'bad')], 'What about getting rid of these?'],
  ['a cross on nothing', [mark('e4', 'bad')], 'What about this square?'],
  ['a mark and a cross', [mark('e4'), mark('g8', 'bad')], 'What do you think of this?'],
  ['both', [arrow('g1', 'f3'), mark('e5')], 'What do you think of this?'],
])('%s', (_, strokes, says) => {
  expect(questionAbout({ fen: START_FEN, strokes })).toBe(says);
});

test('a drawing belongs to the first question that was asked with it, and what is drawn next to the next one', () => {
  const asks = (id: string, ...strokes: readonly Stroke[]): UserItem => ({ kind: 'user', id, text: 'Why?', createdAt: '', board: boardForCoach({ ...positionBoard('p', START_FEN), drawn: strokes.length > 0 ? { fen: START_FEN, strokes } : null }) });
  const plan = [arrow('g1', 'f3'), arrow('f3', 'e5')];
  expect([...drewWith([asks('a'), asks('b', ...plan), asks('c', ...plan), asks('d', mark('e4')), asks('e'), asks('f', mark('e4'))]).keys()]).toEqual(['b', 'd', 'f']);
});

test('one press asks about it, before what the app offers and after what the coach asks', () => {
  const press = pressFor(positionBoard('p', START_FEN), { fen: START_FEN, strokes: [arrow('g1', 'f3')] })!;
  const option = (label: string) => ({ label, message: label, detail: null, start: null });
  const labels = (offers: ReturnType<typeof withDrawing>) => [offers.prompt, ...offers.options.map(({ label }) => label)];
  expect(labels(withDrawing(null, true, press))).toEqual(['The coach sees what you drew', 'What about this move?']);
  expect(labels(withDrawing({ prompt: null, options: [option('Who is better?')] }, true, press))).toEqual(['The coach sees what you drew', 'What about this move?', 'Who is better?']);
  expect(labels(withDrawing({ prompt: 'Shall we go on?', options: [option('Yes')] }, false, press))).toEqual(['Shall we go on?', 'Yes', 'What about this move?']);
});

test('in a puzzle the press plays the first move that was drawn, says nothing of mate, and is not there for a mark', () => {
  const fen = '6k1/P4ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
  const puzzle = { id: 'a', kind: 'tactic', fen, orientation: 'white', lead_in: null, fen_before_lead_in: null, solution: [{ uci: 'd1d8', san: 'Rd8#' }], acceptable: [], themes: [], explanation: '' };
  const board = newBoard('p', { kind: 'puzzles', id: 's', title: null, count: 1, done: 0, resume: null, waits: null, session: sessionAt({ set: { id: 's', puzzles: [puzzle] } as unknown as PuzzleSet, progress: EMPTY_PROGRESS }, 0, 0) }, { line: lineFrom(fen, [], 'me') });
  const press = (...strokes: readonly Stroke[]) => pressFor(board, { fen, strokes });
  expect(press(mark('g8'), arrow('d1', 'd8'), arrow('d8', 'g8'))).toMatchObject({ label: 'Play Rd8', act: { kind: 'move', uci: 'd1d8' } });
  expect(press(arrow('a7', 'a8'))).toMatchObject({ label: 'Play a8=Q', act: { kind: 'move', uci: 'a7a8q' } });
  expect(withDrawing(null, true, press(arrow('d1', 'd8'))!).prompt).toBe('Is that it? Play it and see');
  expect(press(arrow('g8', 'f8'))).toBeNull();
  expect(press(mark('g8'))).toBeNull();
});

test('on an earlier position of a puzzle there is no press that would play nothing', () => {
  const asks = '6k1/5ppp/8/8/8/P7/5PPP/3R2K1 w - - 0 2';
  const before = '7k/5ppp/8/8/8/P7/5PPP/3R2K1 b - - 0 1';
  const puzzle = { id: 'a', kind: 'tactic', fen: asks, orientation: 'white', lead_in: { uci: 'h8g8', san: 'Kg8' }, fen_before_lead_in: before, solution: [{ uci: 'd1d8', san: 'Rd8#' }], acceptable: [], themes: [], explanation: '' };
  const opened = withPuzzle(setBoard('p', 's'), sessionAt({ set: { id: 's', puzzles: [puzzle] } as unknown as PuzzleSet, progress: EMPTY_PROGRESS }, 0, 0));
  const board = actOnPuzzle(opened, { type: 'lead_in_played', now: 1 });
  expect(pressFor(board, { fen: asks, strokes: [arrow('d1', 'd8')] })?.label).toBe('Play Rd8');
  expect(pressFor(step(board, -1), { fen: before, strokes: [arrow('h8', 'g8')] })).toBeNull();
});
