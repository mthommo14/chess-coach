import type { GameReview } from '@/api/types';

import { marksOf } from '../board/marks';
import { FULL_DEPTH, STEP_DEPTH, type EngineState } from '../engine/engine';
import { makeShow, startShow, tryMove } from '../store/layers';
import { lineFrom } from '../store/line';
import { newTab, START_FEN, type Tab } from '../store/model';
import { evaluationOf, looksFor } from './evaluation';
import { bestShow, whyShow } from './shows';

const MOVES = ['e2e4', 'e7e5', 'd1h5', 'g8f6'];
const line = lineFrom(START_FEN, MOVES.map((uci) => ({ uci })), () => 'me');
const fenAfter = (ply: number) => (ply === 0 ? START_FEN : line.moves[ply - 1]!.fen);

const REVIEW = {
  id: 'g1',
  moves: line.moves.map(({ uci, san }, index) => ({
    ply: index + 1, uci, san, fen_before: fenAfter(index), eval_cp: [30, 40, -20, 250][index], label: index === 3 ? 'Blunder' : 'Good', by: index % 2 ? 'opponent' : 'you',
    comment: index === 3 ? 'Loses the e5 pawn. And more.' : '', best_comment: 'Guards the pawn.',
    reply_line: index === 3 ? [{ uci: 'h5e5', san: 'Qxe5+', says: 'The queen takes the pawn.', attacks: [] }] : [{ uci: 'b8c6', san: 'Nc6', says: null, attacks: [] }],
    best_line: [{ uci: 'b8c6', san: 'Nc6', says: 'You guard it.', attacks: [] }], stop: index === 3,
  })),
} as unknown as GameReview;

const game = (cursor: number): Tab => ({ ...newTab('t', { kind: 'game', id: 'g1', speed: 'rapid', outcome: 'lost', ready: true }), line: { ...line, cursor } });
/** The browser's engine, having looked at one position. */
const found = (fen: string, cp: number, move: string): EngineState => ({ status: 'ready', found: new Map([[`1 ${fen}`, { fen, depth: 12, finished: 0, lines: [{ cp, moves: [move] }] }]]) });
const NOTHING: EngineState = { status: 'ready', found: new Map() };

test('an analysed game shows the numbers kept with it, and asks the engine for nothing', () => {
  const tab = game(2);
  expect(evaluationOf(tab, NOTHING, REVIEW)).toMatchObject({ cp: 40, status: 'ready' });
  expect(looksFor(tab, REVIEW)).toEqual([]);
});

test('a position the engine has not reached has no score, whatever it found for the one before', () => {
  const tried = tryMove(game(2), 'g1f3');
  expect(evaluationOf(tried, found(fenAfter(2), 99, 'b8c6'), REVIEW)).toMatchObject({ cp: null, lines: [], status: 'thinking' });
  expect(looksFor(tried, REVIEW)).toMatchObject([{ depth: FULL_DEPTH }]);
});

test('"why" starts before the move, with the scores the game already has', () => {
  const show = whyShow(REVIEW, 4, true)!;
  expect(show.start).toBe(fenAfter(3));
  expect(show.startCp).toBe(-20);
  expect(show.steps.map((step) => step.says)).toEqual(['Loses the e5 pawn.', 'The queen takes the pawn.']);
  const tab = startShow(game(4), show);
  expect(evaluationOf(tab, NOTHING, REVIEW).cp).toBe(-20);
  // Only the reply has no number of its own yet.
  expect(looksFor(tab, REVIEW)).toMatchObject([{ fen: show.steps[1]!.fen, depth: STEP_DEPTH }]);
  expect(marksOf(tab, evaluationOf(tab, NOTHING, REVIEW), REVIEW, null).grade).toBeNull();
});

test('the best move keeps the score the position had', () => {
  expect(bestShow(REVIEW, 4, true)!.steps[0]).toMatchObject({ san: 'Nc6', cp: -20, says: 'Guards the pawn.' });
});

test('two attacks at once are drawn, from the square the piece landed on', () => {
  const show = makeShow({ kind: 'line', title: 'Fork', start: START_FEN, steps: [{ uci: 'g1f3', san: 'Nf3', says: null, attacks: ['g5', 'e5'], cp: 0 }] }, false);
  const tab = startShow(game(4), { ...show, at: 1 });
  expect(marksOf(tab, evaluationOf(tab, NOTHING, null), null, null).arrows).toEqual([
    { from: 'f3', to: 'g5', tone: 'neutral' },
    { from: 'f3', to: 'e5', tone: 'neutral' },
  ]);
});

test('the engine\'s arrow is drawn only when it is wanted', () => {
  const tab = { ...tryMove(game(2), 'g1f3') };
  const at = evaluationOf(tab, found(tab.trial!.line.moves[0]!.fen, 10, 'b8c6'), null);
  expect(at.cp).toBe(10);
  expect(marksOf(tab, at, null, null).arrows).toEqual([]);
  expect(marksOf({ ...tab, arrows: true }, at, null, null).arrows).toEqual([{ from: 'b8', to: 'c6', tone: 'neutral' }]);
});

test('a finished game has its result for a score', () => {
  const mated = { ...newTab('m', { kind: 'play', label: null }), line: { ...lineFrom(START_FEN, ['f2f3', 'e7e5', 'g2g4', 'd8h4'].map((uci) => ({ uci })), () => 'me') } } as Tab;
  const at = { ...mated, line: { ...mated.line, cursor: 4 } };
  expect(evaluationOf(at, NOTHING, null)).toMatchObject({ cp: -10_000, status: 'over' });
  expect(looksFor(at, null)).toEqual([]);
});
