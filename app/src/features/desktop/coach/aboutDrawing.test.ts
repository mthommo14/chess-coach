import type { UserItem } from '@/features/chat/chatReducer';

import { boardForCoach } from '../store/forCoach';
import { START_FEN, type Stroke } from '../store/model';
import { positionBoard } from '../store/play';
import { drewWith, questionAbout, withDrawing } from './aboutDrawing';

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
  const drawn = { fen: START_FEN, strokes: [arrow('g1', 'f3')] };
  const option = (label: string) => ({ label, message: label, detail: null, start: null });
  const labels = (offers: ReturnType<typeof withDrawing>) => [offers.prompt, ...offers.options.map(({ label }) => label)];
  expect(labels(withDrawing(null, true, drawn))).toEqual(['The coach sees what you drew', 'What about this move?']);
  expect(labels(withDrawing({ prompt: null, options: [option('Who is better?')] }, true, drawn))).toEqual(['The coach sees what you drew', 'What about this move?', 'Who is better?']);
  expect(labels(withDrawing({ prompt: 'Shall we go on?', options: [option('Yes')] }, false, drawn))).toEqual(['Shall we go on?', 'Yes', 'What about this move?']);
});
