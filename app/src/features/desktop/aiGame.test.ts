import type { AiGame, AiMove } from '@/api/types';

import { aiCostly, aiPositions, endText, winnerName } from './aiGame';
import { START } from './reviewModel';

const move = (ply: number, san: string, uci: string, label: AiMove['label'] = null): AiMove => ({ ply, san, uci, said: 'Because.', seconds: 4.2, refused: [], label });
const MOVES = [move(1, 'e4', 'e2e4', 'Best'), move(2, 'f6', 'f7f6', 'Mistake'), move(3, 'Ke2', 'e1e2', 'Blunder')];
const game = (result: string, ended_by: string) => ({ result, ended_by, white: { name: 'One' }, black: { name: 'Other' } }) as unknown as AiGame;

test('there is a position for the start and after every move', () => {
  const all = aiPositions(MOVES);
  expect(all).toHaveLength(4);
  expect(all[0]).toEqual({ fen: START, lastMove: null });
  expect(all[3]!.lastMove).toEqual({ from: 'e1', to: 'e2' });
  expect(all[3]!.fen).toContain('PPPPKPPP');
});

test('both sides’ costly moves get a dot, and none while the game waits for Stockfish', () => {
  expect(aiCostly(MOVES)).toEqual([{ ply: 2, grade: 'mistake' }, { ply: 3, grade: 'blunder' }]);
  expect(aiCostly(MOVES.map((one) => ({ ...one, label: null })))).toEqual([]);
});

test('the result says who won and how it ended', () => {
  expect(winnerName(game('0-1', 'checkmate'))).toBe('Other');
  expect(winnerName(game('1/2-1/2', 'stalemate'))).toBeNull();
  expect(endText(game('0-1', 'checkmate'))).toBe('0-1 by checkmate');
  expect(endText(game('1/2-1/2', 'threefold repetition'))).toBe('½-½ by threefold repetition');
  expect(endText(game('1-0', 'no legal move given'))).toBe('1-0, no legal move given');
});
