import type { GameReview, Lesson, ReviewMove } from '@/api/types';

import { gameLoaded, gameTab, lessonTab } from '../store/subjects';
import { promptOf } from './prompt';

const FEN = 'r1b1r1k1/ppq2ppp/2p5/4n3/3p4/1B4P1/PPP1NP1P/R2QR1K1 w - - 0 19';
const move = (set: Partial<ReviewMove>): ReviewMove => ({
  ply: 1, san: 'Qxd4', uci: 'd1d4', fen_before: FEN, label: 'Blunder', by: 'you', eval_cp: -586, win: 10, best: 'Nxd4', clock_s: null, spent_s: null, puzzles: [],
  mark: null, comment: '', best_comment: null, best_line: [], reply_line: [], stop: true, ...set,
});
const game = { id: 'g', time_class: 'rapid', outcome: 'lost', color: 'white' } as const;
const review = (one: ReviewMove) => ({ ...game, analysed: true, moves: [one] }) as unknown as GameReview;
const asked = (one: ReviewMove) => promptOf(gameLoaded(gameTab('t', game), review(one)), review(one), null);

test('a mistake asks what else there was, and where when the better move takes on the same square', () => {
  expect(asked(move({ best_line: [{ uci: 'e2d4', san: 'Nxd4', says: '', attacks: [] }] }))).toBe('What else could take on d4?');
  expect(asked(move({ best_line: [{ uci: 'e2f4', san: 'Nf4', says: '', attacks: [] }] }))).toBe('What would you play instead?');
  expect(asked(move({ by: 'opponent' }))).toBe('How can you punish that?');
  expect(asked(move({ label: 'Best' }))).toBeNull();
});

test('a lesson says where the player leaves it, with the games it was counted in', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const lesson = {
    id: 'l', side: 'white', intro: 'First. Second.',
    lines: [{ id: 'a', name: 'Main', moves: [{ uci: 'e2e4', san: 'e4' }], drills: 0 }],
    your_record: { games: 11, leaves: [{ fen: start, move: { uci: 'd2d4', san: 'd4' }, by: 'you', lesson_moves: [{ uci: 'e2e4', san: 'e4' }], games: 8 }] },
  } as unknown as Lesson;
  expect(promptOf(lessonTab('t', lesson), null, lesson)).toBe('You played **1.d4** in 8 of 11 games. Try **1.e4** instead.');
  expect(promptOf(lessonTab('t', lesson), null, { ...lesson, your_record: null })).toBe('First.');
});
