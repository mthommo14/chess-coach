import type { GameReview, GameSummary, ReviewMoment, ReviewMove } from '@/api/types';

import { blunderIdea, gamesToRead, isIdea, turningIdea } from './idea';
import { START } from './reviewModel';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const move = (ply: number, san: string, uci: string, fen: string, by: 'you' | 'opponent', win: number) =>
  ({ ply, san, uci, fen_before: fen, by, win, best: 'Qh5', label: 'Blunder' }) as unknown as ReviewMove;
const moment = (more: Partial<ReviewMoment>) =>
  ({ ply: 3, move: '2.Nf3', by: 'you', label: 'Blunder', win_before: 71.6, win_after: 24.2, best: 'Qh5', ...more }) as unknown as ReviewMoment;
const review = (more: Partial<GameReview>) =>
  ({
    id: 'game_1', color: 'white', outcome: 'lost', opponent: 'Alex',
    moves: [move(1, 'e4', 'e2e4', START, 'you', 53), move(2, 'e5', 'e7e5', AFTER_E4, 'opponent', 71.6), move(3, 'Nf3', 'g1f3', AFTER_E5, 'you', 24.2)],
    moments: [], report: null, ...more,
  }) as unknown as GameReview;
const game = (id: string, blunders: number | null, analysed = true) => ({ id, blunders, analysed }) as unknown as GameSummary;

test('a blunder is shown on the position it was played from', () => {
  const idea = blunderIdea(review({ moments: [moment({ by: 'opponent' }), moment({ label: 'Mistake' }), moment({})] }))!;
  expect(idea.fen).toBe(AFTER_E5);
  expect(idea.lastMove).toEqual({ from: 'e7', to: 'e5' });
  expect(idea.title).toBe('Look at move 2 again');
  expect(idea.label).toBe('Move 2 against Alex');
  expect(idea.askPly).toBe(3);
  expect(idea.said.join(' ').trim()).toBe('You lost this one to Alex. 2.Nf3 took your win chance from 72% to 24%. What would you play instead? Try your move on the board.');
  expect(isIdea(idea.id)).toBe(true);
  expect(isIdea('position_1')).toBe(false);
});

test('a win is told as a win, and the better move is never named', () => {
  const idea = blunderIdea(review({ outcome: 'won', moments: [moment({})] }))!;
  expect(idea.said.join(' ').trim()).toContain('You won this one against Alex, but 2.Nf3 took');
  expect(JSON.stringify(idea)).not.toContain('Qh5');
});

test('without a blunder the turning point is shown, with the player to move whoever played it', () => {
  expect(blunderIdea(review({}))).toBeNull();
  const report = (turning_ply: number | null) => ({ turning_ply }) as unknown as GameReview['report'];
  const mine = turningIdea(review({ report: report(3) }))!;
  expect(mine.fen).toBe(AFTER_E5);
  expect(mine.askPly).toBe(3);
  expect(mine.said.join(' ').trim()).toBe('You lost this one to Alex. It turned on 2.Nf3: your win chance went from 72% to 24%. What would you play instead? Try your move on the board.');
  const theirs = turningIdea(review({ report: report(2) }))!;
  expect(theirs.fen).toBe(AFTER_E5);
  expect(theirs.said.join(' ').trim()).toContain('What would you play now? Try your move on the board.');
  // Their move, so the one to judge is the player's answer to it.
  expect(theirs.askPly).toBe(3);
  expect(turningIdea(review({ report: report(null) }))).toBeNull();
});

test('the three newest analysed games are looked at for a blunder, then the newest for its turning point', () => {
  expect(gamesToRead([])).toEqual([]);
  expect(gamesToRead([game('new', null, false)])).toEqual([]);
  expect(gamesToRead([game('new', null, false), game('a', 0), game('b', 2), game('c', 1), game('d', 3)])).toEqual(['b', 'c', 'a']);
  expect(gamesToRead([game('a', 1), game('b', 0)])).toEqual(['a']);
});

test('nothing is asked where the player had no move to make', () => {
  const report = { turning_ply: 2 } as unknown as GameReview['report'];
  const last = turningIdea(review({ report, moves: review({}).moves.slice(0, 2) }))!;
  expect(last.askPly).toBeNull();
  expect(last.said.join(' ').trim()).not.toContain('?');
});
