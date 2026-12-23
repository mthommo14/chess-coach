import type { AiGame, AiMove } from '@/api/types';

import { lineFrom } from '../store/line';
import { newBoard, START_FEN, type Board, type Subject } from '../store/model';
import { aiOffers, endOf, moverOf, noteOn } from './aiTalk';

const LINE = lineFrom(START_FEN, [{ uci: 'f2f3' }, { uci: 'e7e5' }, { uci: 'g2g4' }, { uci: 'd8h4' }], 'engine');
const move = (set: Partial<AiMove>) => ({ san: 'g4', refused: [], ...set }) as AiMove;
const side = (name: string, accuracy: number | null) => ({ id: name, name, accuracy, labels: {}, refused: 0 });
const game = (set: Partial<AiGame> = {}) =>
  ({ status: 'done', white: side('Opus 5.5', 61.6), black: side('Opus 5.6', 98.2), result: '0-1', ended_by: 'checkmate', turning_ply: 3, moves: LINE.moves, ...set }) as unknown as AiGame;
const board = (status: string, cursor = 4, mine: string | null = null): Board => newBoard('b', { kind: 'ai', id: 'g', title: '', status, mine } as Subject, { line: { ...LINE, cursor } });
const labels = (one: Board, own: AiGame | null = game(), asked: readonly string[] = []) => aiOffers(one, own, (words) => asked.includes(words)).map(({ label }) => label);

test('what Stockfish made of a move stands apart from what the side said, and only where the move was bad', () => {
  const fen = LINE.moves[1]!.fen;
  expect(noteOn(move({ label: 'Blunder', comment: 'Lets them give mate.', best: 'e4' }), fen)).toBe('Stockfish: Lets them give mate. 2.e4 was better.');
  expect(noteOn(move({ label: 'Best', comment: 'Keeps the game level.', best: 'g4' }), fen)).toBeNull();
  expect(noteOn(move({ refused: ['Ke4', 'Nd5'] }), fen)).toBe('Tried Ke4 and Nd5 first, which is not allowed.');
  expect(noteOn(move({ refused: ['Ke4'], label: 'Mistake', comment: 'Loses a pawn.', best: null }), fen)).toBe('Tried Ke4 first, which is not allowed. Stockfish: Loses a pawn.');
});

test('the moves from before the player took a side are not theirs', () => {
  const mine = game({ white: { ...side('You', null), id: 'you' }, from: { id: 'x', ply: 2 } });
  expect([moverOf(mine, 'white', 1), moverOf(mine, 'black', 2), moverOf(mine, 'white', 3)]).toEqual(['White', 'Opus 5.6', 'You']);
});

test('how it came out is said once Stockfish has looked at it', () => {
  expect(endOf(game(), LINE)).toBe('Checkmate. Opus 5.6 beat Opus 5.5. It turned on 2.g4. Accuracy: 62 for White, 98 for Black. One game does not show who is stronger.');
  expect(endOf(game({ result: '*', ended_by: 'stopped' }), LINE)).toBe('The game was ended after 2 moves, before anybody had won.');
  expect(endOf(game({ status: 'reviewing' }), LINE)).toBeNull();
});

test('a game that waits can go on or end, and one that goes on can be asked about', () => {
  expect(labels(board('paused'))).toEqual(['Go on with the game', 'End it here']);
  expect(labels(board('playing'))).toEqual(['Who is better, and why?', 'What are the two of them trying to do?']);
  expect(labels(board('playing'), game(), ['Who is better, and why?'])).toEqual(['What are the two of them trying to do?']);
  expect(labels(board('playing', 4, 'white'))).toEqual([]);
  expect(labels(board('your_move', 4, 'white'))).toEqual([]);
  expect(labels(board('paused'), null)).toEqual([]);
});

test('a game that is over leads to the move it turned on, and can be played on from there', () => {
  expect(labels(board('done'))).toEqual(['Show me where it turned, 2.g4']);
  expect(labels(board('done', 1))).toEqual(['Show me where it turned, 2.g4', 'Play it on from here']);
  expect(labels(board('done', 3))).toEqual(['Why did the game turn on 2.g4?', 'Play it on from here']);
  expect(labels(board('done', 3), game({ turning_ply: null }))).toEqual(['Play it on from here']);
});
