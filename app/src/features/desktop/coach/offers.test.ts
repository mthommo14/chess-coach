import type { GameReview, ReviewMove } from '@/api/types';
import type { TranscriptItem } from '@/features/chat/chatReducer';

import { lineFrom } from '../store/line';
import { freeBoard, newBoard, START_FEN, type Board, type GameSubject } from '../store/model';
import { offersOf, questionsAbout } from './offers';
import type { Known } from './told';

const LINE = { ...lineFrom(START_FEN, [{ uci: 'e2e4' }, { uci: 'c7c6' }, { uci: 'd2d4' }, { uci: 'd7d5' }], 'me'), cursor: 0 };
const move = (ply: number, set: Partial<ReviewMove> = {}) => ({ ply, san: 'e4', label: 'Best', mark: null, by: 'you', stop: false, puzzles: [], ...set }) as unknown as ReviewMove;
const review = {
  analysed: true,
  moments: [{ ply: 2 }, { ply: 3 }],
  moves: [move(1), move(2, { by: 'opponent', label: 'Mistake' }), move(3, { label: 'Blunder', puzzles: ['p'] }), move(4)],
} as unknown as GameReview;
const KNOWN: Known = { review, lesson: null, ai: null };
const subject: GameSubject = { kind: 'game', id: 'g', speed: 'blitz', outcome: 'lost', opponent: null, endedAt: null, ready: true, toSee: [2, 3] };
const at = (cursor: number, set: Partial<Board> = {}) => newBoard('b', subject, { line: { ...LINE, cursor }, ...set });
const labels = (board: Board, items: readonly TranscriptItem[] = []) => {
  const offers = offersOf(board, KNOWN, items);
  return offers && [offers.prompt, ...offers.options.map(({ label }) => label)];
};

test('a game is gone through from moment to moment', () => {
  expect(labels(at(0))).toEqual([null, 'Show me the first moment']);
  expect(labels(at(2))).toEqual(['Moment 1 of 2', 'Why is it bad?', 'Next moment']);
  expect(labels(at(3))).toEqual(['Moment 2 of 2', 'Let me try this one again', 'Why is it bad?', 'Puzzles from this game', 'Play it on from here', 'Look at another game']);
  expect(labels(at(1, { subject: { ...subject, toSee: [3] } }))).toEqual([null, 'Next moment']);
  expect(labels(at(4))).toBeNull();
  expect(offersOf(at(0), KNOWN, [])!.options[0]!.act).toEqual({ kind: 'go', ply: 2 });
});

test('a question that was asked is not offered again', () => {
  const asked = { kind: 'user', id: 'u', text: 'Why is it bad?', createdAt: '', board: { fen: LINE.moves[1]!.fen } } as unknown as TranscriptItem;
  expect(labels(at(2), [asked])).toEqual(['Moment 1 of 2', 'Next moment']);
  expect(labels(at(3), [asked])).toContain('Why is it bad?');
});

test('nothing is offered over a move that is being tried again', () => {
  expect(labels(at(2, { retry: 3 }))).toBeNull();
  expect(labels(at(3, { trial: { line: LINE, before: null, retryOf: 3, judged: null, find: null } }))).toBeNull();
});

test('a position gets questions that are true of it', () => {
  expect(questionsAbout(START_FEN, 'white')).toEqual([]);
  // The queen attacks the knight on e5, and nothing guards it.
  expect(questionsAbout('rnb1kbnr/pppp1ppp/8/4N1q1/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4', 'white')[0]).toBe('Is my knight on e5 in danger?');
  // The bishop attacks Black's queen, and it is White's move.
  expect(questionsAbout('rnb1kbnr/pppp1ppp/8/4p1q1/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3', 'white')).toContain('Can I take the queen on g5?');
  expect(questionsAbout('rnbqkbnr/ppppp1pp/8/5p1Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2', 'black')[0]).toBe('What is the best way out of check?');
  expect(questionsAbout('r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', 'white')).toContain('Should I castle now?');
  expect(questionsAbout('8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', 'white')).toEqual(['Is this ending won?', 'What is my plan here?']);
  expect(questionsAbout('8/8/8/4k3/8/8/4P3/4K3 b - - 0 1', 'white')).toEqual(['Is this ending won?', 'What does Black want here?']);
  expect(questionsAbout('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', 'white')).toEqual([]);
});

test('questions about a position are offered on a board that was set up, and go once something was said', () => {
  const set = freeBoard('b', { line: { start: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', moves: [], cursor: 0 } });
  expect(labels(set)).toEqual([null, 'Is this ending won?', 'What is my plan here?']);
  expect(labels(set, [{ kind: 'notice', id: 'n', text: '', createdAt: '' } as TranscriptItem])).toBeNull();
  expect(labels(freeBoard('b'))).toBeNull();
});
