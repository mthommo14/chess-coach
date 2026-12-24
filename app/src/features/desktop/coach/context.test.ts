import type { AssistantItem, TranscriptItem } from '@/features/chat/chatReducer';

import { lineFrom } from '../store/line';
import { START_FEN } from '../store/model';
import { aboutByRow } from './context';
import { readMoves, type KnownLine } from './moves';

const line = (...ucis: string[]) => lineFrom(START_FEN, ucis.map((uci) => ({ uci })), 'coach');
/** 1.d4 Nf6 2.c4 e6 3.g3 d5 4.Bg2 Be7 5.Nf3 O-O 6.Bd2 a5, the closed Catalan: White's pawn stays on c4. */
const LESSON = line('d2d4', 'g8f6', 'c2c4', 'e7e6', 'g2g3', 'd7d5', 'f1g2', 'f8e7', 'g1f3', 'e8g8', 'c1d2', 'a7a5');
const ASKED = LESSON.moves[6]!.fen;

const question = (id: string, text: string, fen = ASKED) => ({ kind: 'user', id, text, createdAt: '', board: { fen } }) as unknown as TranscriptItem;
const answer = (id: string, text: string, status = 'done') => ({ kind: 'assistant', id, createdAt: '', status, parts: [{ kind: 'text', id: `${id}.t`, text }] }) as unknown as AssistantItem;

/** Each move in the words of an answer, with the moves that led to it. */
function pressed(items: readonly TranscriptItem[], id: string, boards: readonly KnownLine[] = [LESSON]) {
  const item = items.find((one) => one.id === id) as AssistantItem;
  const part = item.parts[0] as { readonly text: string };
  const { lines, at } = aboutByRow(items, boards).get(id)!;
  const { pieces } = readMoves([part.text], lines, at);
  return pieces[0]!.flatMap((piece) => (piece.kind === 'move' ? [[piece.number + piece.san, piece.line.moves.map(({ san }) => san).join(' ')]] : []));
}

const TALK = [
  question('q1', 'I want 4...dxc4 and to hold the pawn.'),
  answer('a1', 'After 4...dxc4 5.Nf3 it is held with 5...Bb4+, then 6.Bd2 a5 7.Qc1 Bxd2+ 8.Nbxd2 b5.'),
  question('q2', 'What are the tries for White?'),
  answer('a2', 'The move is 7.Qc2 rather than the 7.Qc1 I showed you: 6.Bd2 a5 7.Qc2 Nc6 8.Bxb4 axb4.'),
];

test('a move opens the line that the talk is about, and not a lesson in which it is legal too', () => {
  const taken = 'd4 Nf6 c4 e6 g3 d5 Bg2 dxc4 Nf3 Bb4+ Bd2 a5';
  const found = pressed(TALK, 'a2');
  expect(found.slice(0, 2)).toEqual([['7.Qc2', `${taken} Qc2`], ['7.Qc1', `${taken} Qc1`]]);
  // In the lesson this one is not legal, and it was no button.
  expect(found.at(-2)).toEqual(['8.Bxb4', `${taken} Qc2 Nc6 Bxb4`]);
  expect(found).toHaveLength(8);
});

test('a question at another position is about the board it was asked at', () => {
  const at = LESSON.moves[11]!.fen;
  const talk = [...TALK, question('q3', 'And here?', at), answer('a3', '7.Qc2 is played most.')];
  expect(pressed(talk, 'a3')).toEqual([['7.Qc2', 'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O Bd2 a5 Qc2']]);
});

test('what was said stays about its line while the board goes on, and finds a game that comes after the words', () => {
  const item = answer('b1', '6.Bd2 comes next.');
  expect(pressed([item], 'b1', [{ start: START_FEN, moves: [] }])).toEqual([]);
  expect(pressed([item], 'b1')).toHaveLength(1);
  const before = aboutByRow([item], [LESSON]).get('b1');
  expect(aboutByRow([item], [line('e2e4')]).get('b1')).toBe(before);
});

test('an answer that is still being written is read again each time', () => {
  const half = answer('c1', 'Then 5.Nf3', 'streaming');
  expect(aboutByRow([half], [LESSON]).get('c1')).not.toBe(aboutByRow([half], [LESSON]).get('c1'));
});

test('a move without a number is about the position the player asked at, and keeps the way there', () => {
  const alone = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
  expect(pressed([question('q', 'And now?', alone), answer('d1', 'You can play Kd2.')], 'd1')).toEqual([['Kd2', 'Kd2']]);
  expect(pressed([question('q', 'And now?'), answer('d2', 'He can play Nc6.')], 'd2')).toEqual([['Nc6', 'd4 Nf6 c4 e6 g3 d5 Bg2 Nc6']]);
});
