/** The steps that play like a beginner. The cases are those of `engine/tests/test_steps.py`, which has the same rules. */
import { Chess } from 'chess.js';

import type { StockfishStep } from '@/api/types';

import { gain, gauss, MATE, pick, scoreOf, SOONER, stepOf, type Seen } from './steps';
import { MATE as KEPT_MATE } from './uci';

const QUEEN_AND_A_GUARDED_PAWN = '4k3/2p5/3p4/8/8/8/8/3QK3 w - - 0 1';

function look(fen: string, san: string, score: number, reply: string | null = null): Seen {
  const chess = new Chess(fen);
  const uci = chess.move(san).lan;
  return { uci, score, reply: reply && chess.move(reply).lan };
}
const choose = (fen: string, last: string | null, seen: readonly Seen[], step: Parameters<typeof pick>[3]) => pick(fen, last, seen, step, () => 0.5, () => 0);

test('a beginner takes a guarded pawn when it does not see the answer', () => {
  const fen = QUEEN_AND_A_GUARDED_PAWN;
  const seen = [look(fen, 'Kd2', 700, 'Kd7'), look(fen, 'Qe2+', 690, 'Kd7'), look(fen, 'Qxd6', -100, 'cxd6')];
  expect(choose(fen, null, seen, { thinks_of: 1, sees: 0, taste: 0 })).toBe('d1d6');
  expect(choose(fen, null, seen, { thinks_of: 1, sees: 1, taste: 0 })).toBe('e1d2');
});

test('a beginner that thinks of nothing still takes back', () => {
  const chess = new Chess('4k3/8/8/3p4/4P3/3P4/8/4K3 b - - 0 1');
  chess.move('dxe4');
  const fen = chess.fen();
  const seen = [look(fen, 'Ke2', -100, 'Kd7'), look(fen, 'dxe4', 100, 'Kd7')];
  expect(choose(fen, 'e4', seen, { thinks_of: 0, sees: 0, taste: 0 })).toBe('d3e4');
});

test('a quicker mate is worth more, and being mated later is better', () => {
  expect(scoreOf(KEPT_MATE - 1) - scoreOf(KEPT_MATE - 2)).toBe(SOONER);
  expect(scoreOf(KEPT_MATE - 1)).toBe(MATE - SOONER);
  expect(scoreOf(1 - KEPT_MATE)).toBeLessThan(scoreOf(2 - KEPT_MATE));
  expect(scoreOf(2 - KEPT_MATE)).toBeLessThan(0);
  expect(scoreOf(-250)).toBe(-250);
});

test('what a move takes at first sight', () => {
  const moves = new Chess('1n2k3/P7/8/3pP3/8/8/8/4K3 w - d6 0 1').moves({ verbose: true });
  const worth = ['exd6', 'axb8=Q', 'a8=Q', 'Ke2'].map((san) => gain(moves.find((one) => one.san.replace(/[+#]/, '') === san)!));
  expect(worth).toEqual([100, 1100, 800, 0]);
});

test('taste lies around zero and is as wide as it says', () => {
  const many = Array.from({ length: 4000 }, () => gauss(50));
  const mean = many.reduce((sum, one) => sum + one, 0) / many.length;
  const spread = Math.sqrt(many.reduce((sum, one) => sum + (one - mean) ** 2, 0) / many.length);
  expect(Math.abs(mean)).toBeLessThan(5);
  expect(Math.abs(spread - 50)).toBeLessThan(5);
});

describe('the step an opponent plays at', () => {
  const STEPS = [{ step: 3, depth: 4 }, { step: 6, depth: 4 }] as unknown as StockfishStep[];

  test('is the one named, or the one nearest the player', () => {
    expect(stepOf(6, STEPS, null)?.step).toBe(6);
    expect(stepOf('near', STEPS, { level: 6 })?.step).toBe(6);
  });

  test('is a gentle one where nothing was measured, and none before anything is known', () => {
    expect(stepOf('near', STEPS, { level: null })?.step).toBe(3);
    expect(stepOf('near', STEPS, null)).toBeNull();
    expect(stepOf(6, null, { level: 6 })).toBeNull();
  });
});
